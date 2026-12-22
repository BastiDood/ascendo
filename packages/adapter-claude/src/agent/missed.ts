import { rename, writeFile } from 'node:fs/promises';

import {
	getSessionMessages,
	getSubagentMessages,
	type SDKAssistantMessage,
	type SDKUserMessage,
	type SessionMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { decodeLines } from '@ascendo/adapter/evidence';
import { readLines } from '@ascendo/adapter/lines';
import { redact } from '@ascendo/adapter/redact';
import type { History } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';
import { z } from 'zod';

import type { StartedAgent } from '#session/record.ts';

/** A message of the conversation that the stream left out. */
export type MissedMessage = MissedReply | MissedInput;

interface MissedReply
	extends
		Origin,
		Pick<SDKAssistantMessage, 'type' | 'message'>,
		Partial<Pick<SDKAssistantMessage, 'aborted' | 'error' | 'supersedes'>> {}
interface MissedInput extends Origin, Pick<SDKUserMessage, 'type' | 'message'> {}

interface Origin extends Partial<Pick<SDKAssistantMessage, 'agent_id' | 'subagent_type'>> {
	readonly uuid: string;
	readonly session_id: string;
	readonly parent_tool_use_id: null;
}

/** The missed messages by the ID of the streamed message that they follow. */
export type Missed = ReadonlyMap<string, readonly MissedMessage[]>;

interface StoredSession {
	readonly session: string;
	readonly histories: Iterable<History>;
	readonly started: Iterable<StartedAgent>;
	/** The ID of each message of the stream. */
	readonly streamed: ReadonlySet<string | undefined>;
}

/**
 * The stream leaves out the notifications of background work and the threads of a workflow. The SDK
 * returns both from the histories.
 */
export async function readMissed({ session, histories, started, streamed }: StoredSession) {
	const agents = new Map<string, StartedAgent>();
	for (const agent of started) agents.set(agent.id, agent);

	const missed = new Map<string, MissedMessage[]>();
	for (const { id, file } of histories) {
		const agent = agents.get(id);
		// The stream holds the prompt of a session. Whatever comes before it belongs to a recording.
		if (typeof agent === 'undefined' && id !== session) continue;

		// oxlint-disable-next-line no-await-in-loop -- one history at a time bounds the open files
		const entries = await Array.fromAsync(decodeLines(readLines(file), decodeEntry));
		// oxlint-disable-next-line no-await-in-loop -- as above
		const messages = await conversationOf(session, entries, agent);
		for (const { after, message } of missedIn(messages, streamed, agent)) {
			missed.getOrInsert(after, []).push(message);
		}
	}
	return missed satisfies Missed;
}

/** The conversation in the order of the stream with each missed message in its place. */
export function* completed<Message extends Streamed>(streamed: Iterable<Message>, missed: Missed) {
	for (const message of streamed) {
		yield message;
		if (typeof message.uuid !== 'string') continue;

		const messages = missed.get(message.uuid);
		if (typeof messages !== 'undefined') yield* messages;
	}
}

interface Streamed {
	readonly uuid?: string;
}

/** The raw log holds the same conversation. The normalization of the events reads only the log. */
export async function completeLog(raw: string, missed: Missed, secret: string) {
	const complete = `${raw}.complete`;
	await writeFile(complete, completedLines(raw, missed, secret));
	await rename(complete, raw);
}

async function* completedLines(raw: string, missed: Missed, secret: string) {
	for await (const line of readLines(raw)) {
		yield `${line}\n`;
		const value: unknown = JSON.parse(line);
		const { uuid } = Entry.parse(value);
		if (typeof uuid !== 'string') continue;

		const messages = missed.get(uuid);
		if (typeof messages === 'undefined') continue;
		for (const message of messages) {
			yield `${redact(JSON.stringify(message), secret)}\n`;
		}
	}
}

/** A thread that the stream leaves out as a whole follows the message before its start. */
export function* missedIn(
	messages: Iterable<SessionMessage>,
	streamed: ReadonlySet<string | undefined>,
	agent?: StartedAgent,
) {
	let after = agent?.after;
	for (const { type, uuid, session_id, message } of messages) {
		if (streamed.has(uuid)) {
			after = uuid;
			continue;
		}
		if (typeof after === 'undefined' || type === 'system') continue;

		const origin: Writable<Origin> = { uuid, session_id, parent_tool_use_id: null };
		if (typeof agent !== 'undefined') {
			origin.agent_id = agent.id;
			origin.subagent_type = agent.type;
		}

		yield {
			after,
			message:
				type === 'assistant'
					? ({ ...origin, type, message: Reply.parse(message) } satisfies MissedReply)
					: ({ ...origin, type, message: Input.parse(message) } satisfies MissedInput),
		};
	}
}

/** The SDK types a stored message as `unknown`. The stream types the same message. */
const Reply = z.custom<SDKAssistantMessage['message']>(isMessage);
const Input = z.custom<SDKUserMessage['message']>(isMessage);

function isMessage(value: unknown) {
	return typeof value === 'object' && value !== null && 'content' in value;
}

const Entry = z.looseObject({
	type: z.string(),
	subtype: z.string().exactOptional(),
	uuid: z.string().exactOptional(),
});

type StoredEntry = z.infer<typeof Entry>;

function decodeEntry(value: unknown) {
	return Entry.parse(value);
}

/** The SDK returns only what follows the last compaction. Each earlier part is read on its own. */
async function conversationOf(
	session: string,
	entries: StoredEntry[],
	agent: StartedAgent | undefined,
) {
	const messages = new Map<string, SessionMessage>();
	for (const [end, { subtype }] of entries.entries()) {
		if (subtype !== 'compact_boundary') continue;

		// oxlint-disable-next-line no-await-in-loop -- few compactions
		for (const message of await readPart(session, entries.slice(0, end), agent)) {
			messages.getOrInsert(message.uuid, message);
		}
	}

	for (const message of await readPart(session, entries, agent)) {
		messages.getOrInsert(message.uuid, message);
	}
	return messages.values();
}

/** The store hands over the lines of the file. Otherwise, the SDK finds the file by a variable of the process. */
async function readPart(session: string, entries: StoredEntry[], agent: StartedAgent | undefined) {
	const sessionStore = {
		append: async () => await Promise.resolve(),
		load: async () => await Promise.resolve(entries),
		listSubkeys: async () =>
			await Promise.resolve(
				typeof agent === 'undefined' ? [] : [`subagents/agent-${agent.id}`],
			),
	};
	return typeof agent === 'undefined'
		? await getSessionMessages(session, { sessionStore })
		: await getSubagentMessages(session, agent.id, { sessionStore });
}
