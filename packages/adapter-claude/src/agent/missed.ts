import { appendFile } from 'node:fs/promises';

import {
	getSessionMessages,
	getSubagentMessages,
	type SDKAssistantMessage,
	type SDKUserMessage,
	type SessionMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { decodeLines, metadata } from '@ascendo/adapter/evidence';
import { readLines } from '@ascendo/adapter/lines';
import { redact } from '@ascendo/adapter/redact';
import type { History } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';
import { z } from 'zod';

import type { StartedAgent } from '#session/record.ts';

/** A message of the conversation that the stream left out. */
export type MissedMessage = MissedReply | MissedInput;

/** A text that Claude Code added to the instructions of the model. */
export interface MissedContext extends Origin {
	readonly type: 'context';
	/** What Claude Code calls the text. */
	readonly label: string;
	readonly text: string;
}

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
	/** When the model got the message. */
	readonly timestamp?: string;
	/** When the message began to wait for the model. */
	readonly queuedAt?: string;
	/** The next message of the thread that the stream holds. It gives this one its place. */
	readonly before?: string;
	/** Who wrote a message that Claude Code added. */
	readonly origin?: MessageOrigin;
}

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

	const missed: (MissedMessage | MissedContext)[] = [];
	for (const { id, file } of histories) {
		const agent = agents.get(id);
		// The stream holds the prompt of a session. Whatever comes before it belongs to an earlier message.
		if (typeof agent === 'undefined' && id !== session) continue;

		// oxlint-disable-next-line no-await-in-loop -- one history at a time bounds the open files
		const entries = await Array.fromAsync(decodeLines(readLines(file), decodeEntry));
		// oxlint-disable-next-line no-await-in-loop -- as above
		const messages = await conversationOf(session, agent, entries);
		const known = { messages, streamed, facts: factsOf(entries) };
		for (const message of missedIn(entries, known, agent)) {
			missed.push(message);
		}
	}
	return missed;
}

/** The normalization reads only the log. */
export async function completeLog(
	raw: string,
	secret: string,
	missed: readonly (MissedMessage | MissedContext)[],
) {
	await appendFile(
		raw,
		missed.values().map(message => `${redact(JSON.stringify(message), secret)}\n`),
	);
}

interface KnownMessages extends Pick<StoredSession, 'streamed'> {
	/** The messages of the conversation by ID. A history can also hold abandoned ones. */
	readonly messages: ReadonlyMap<string, SessionMessage>;
	readonly facts: ReadonlyMap<string, MessageFacts>;
}

/** What the SDK drops from each message. */
type MessageFacts = Pick<Origin, 'timestamp' | 'queuedAt' | 'origin'>;

/**
 * By the ID of the message. A message that waited while the model worked is an attachment with that ID. Its
 * own time is the one at which it began to wait. Another row tells when it left the queue.
 */
export function factsOf(entries: Iterable<StoredEntry>) {
	const facts = new Map<string, Writable<MessageFacts>>();
	for (const { uuid, commandUuid, reason, timestamp, origin, attachment } of entries) {
		if (typeof commandUuid === 'string') {
			if (reason !== 'absorbed_mid_turn') continue;
			Object.assign(
				facts.getOrInsertComputed(commandUuid, () => ({})),
				metadata({ timestamp }),
			);
			continue;
		}

		const { source_uuid: source, origin: sender, runId: run } = attachment ?? {};
		const id = source ?? uuid;
		const author = sender ?? origin;
		if (typeof id === 'undefined') continue;

		const fact = facts.getOrInsertComputed(id, () => ({}));
		Object.assign(
			fact,
			typeof source === 'undefined'
				? metadata({ timestamp })
				: metadata({ queuedAt: timestamp }),
		);
		if (typeof author !== 'undefined') {
			const { kind, from, runId = run } = author;
			fact.origin = { kind, ...metadata({ from, runId }) };
		}
	}
	return facts;
}

/** The stream leaves out some messages of a thread or the whole thread of an agent. */
export function* missedIn(
	entries: Iterable<StoredEntry>,
	{ messages, streamed, facts }: KnownMessages,
	agent?: StartedAgent,
) {
	// A conversation before the prompt belongs to an earlier message.
	let began = typeof agent !== 'undefined';
	const waiting: Writable<MissedMessage | MissedContext>[] = [];
	for (const { uuid: id, sessionId = '', attachment, rendered } of entries) {
		const uuid = attachment?.source_uuid ?? id;
		if (typeof uuid === 'undefined') continue;
		if (streamed.has(uuid)) {
			began = true;
			for (const missed of waiting) {
				missed.before = uuid;
				yield missed;
			}
			waiting.length = 0;
			continue;
		}

		const message = messages.get(uuid);
		if (!began && typeof message !== 'undefined') {
			// Only the texts right before the prompt belong to this session, such as that of a hook.
			waiting.length = 0;
			continue;
		}

		const origin: Writable<Origin> = {
			...facts.get(uuid),
			uuid,
			session_id: message?.session_id ?? sessionId,
			parent_tool_use_id: null,
		};
		if (typeof agent !== 'undefined') {
			origin.agent_id = agent.id;
			origin.subagent_type = agent.type;
		}

		if (typeof message === 'undefined') {
			const text = rendered?.map(({ content }) => content).join('\n') ?? '';
			if (typeof attachment === 'undefined' || text === '') continue;
			waiting.push({ ...origin, type: 'context', label: attachment.type, text });
			continue;
		}

		switch (message.type) {
			case 'assistant':
				waiting.push({
					...origin,
					type: message.type,
					message: Reply.parse(message.message),
				});
				break;
			case 'user':
				waiting.push({
					...origin,
					type: message.type,
					message: Input.parse(message.message),
				});
				break;
			case 'system':
				break;
		}
	}
	yield* waiting;
}

/** The SDK types a stored message as `unknown`. The stream types the same message. */
const Reply = z.custom<SDKAssistantMessage['message']>(isMessage);
const Input = z.custom<SDKUserMessage['message']>(isMessage);

function isMessage(value: unknown) {
	return typeof value === 'object' && value !== null && 'content' in value;
}

type MessageOrigin = z.infer<typeof StoredOrigin>;
const StoredOrigin = z.looseObject({
	kind: z.string(),
	/** The subagent that sent a `peer` message. */
	from: z.string().exactOptional(),
	/** The run of the task that a `task-notification` is about. */
	runId: z.string().exactOptional(),
});

type StoredEntry = z.infer<typeof Entry>;
const Entry = z.looseObject({
	type: z.string(),
	subtype: z.string().exactOptional(),
	uuid: z.string().exactOptional(),
	sessionId: z.string().exactOptional(),
	/** What the model reads of an attachment. */
	rendered: z.array(z.looseObject({ content: z.string() })).exactOptional(),
	timestamp: z.string().exactOptional(),
	/** The queued message that this row is about. */
	commandUuid: z.string().exactOptional(),
	/** Why that message left the queue. */
	reason: z.string().exactOptional(),
	origin: StoredOrigin.exactOptional(),
	attachment: z
		.looseObject({
			type: z.string(),
			source_uuid: z.string().exactOptional(),
			runId: z.string().exactOptional(),
			origin: StoredOrigin.exactOptional(),
		})
		.exactOptional(),
});

function decodeEntry(value: unknown) {
	return Entry.parse(value);
}

/** The SDK returns only what follows the last compaction. Each earlier part is read on its own. */
async function conversationOf(
	session: string,
	agent: StartedAgent | undefined,
	entries: StoredEntry[],
) {
	const messages = new Map<string, SessionMessage>();
	for (const [end, { subtype }] of entries.entries()) {
		if (subtype !== 'compact_boundary') continue;

		// oxlint-disable-next-line no-await-in-loop -- few compactions
		for (const message of await readPart(session, agent, entries.slice(0, end))) {
			messages.getOrInsert(message.uuid, message);
		}
	}

	for (const message of await readPart(session, agent, entries)) {
		messages.getOrInsert(message.uuid, message);
	}
	return messages;
}

/** The store hands over the lines of the file. Otherwise, the SDK finds the file by a variable of the process. */
async function readPart(session: string, agent: StartedAgent | undefined, entries: StoredEntry[]) {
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
