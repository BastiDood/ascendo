import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { decodeLines } from '@ascendo/adapter/evidence';
import { settleAll } from '@ascendo/adapter/settle';
import type { BlobPart, CallRecord, Dispatch, ServerTool, TraceEvent } from '@ascendo/core';
import type { HarnessSessions, History, SessionLogs } from '@ascendo/core/harness';
import type { JsonValue, Writable } from 'type-fest';
import { z } from 'zod';

import type { AgentResult } from '#run/agent/index.ts';
import { skillsOf } from '#run/invoked.ts';
import type { PathMap } from '#run/paths/index.ts';
import { forEachInPool } from '#run/pool/index.ts';
import { ResponseBlock } from '#run/servers/tools/parse.ts';
import { writeChanges, writeDatabases, type WorldState } from '#run/snapshot.ts';

import { StoredActivity, StoredEvent } from './events.ts';
import { filesOf } from './files.ts';
import { StoredMessage } from './messages.ts';

/** The thread histories of a Session beside its raw log. */
const HISTORIES = 'histories';

export { filesOf } from './files.ts';

const Value = z.json();
const Call = z.strictObject({
	attempt: z.int().positive(),
	dispatch: z.int().positive(),
	returned: z.int().positive(),
	toolUseId: z.string().exactOptional(),
	threadId: z.string().exactOptional(),
	input: Value,
	result: z.discriminatedUnion('type', [
		z.strictObject({ type: z.literal('text'), text: z.string() }),
		z.strictObject({ type: z.literal('error'), text: z.string() }),
		z.strictObject({ type: z.literal('structured'), value: Value }),
		z.strictObject({
			type: z.literal('blocks'),
			content: z.array(ResponseBlock),
		}),
	]),
}) satisfies z.ZodType<CallRecord<JsonValue, JsonValue>>;

const Manifest = z.strictObject({
	main: z.string().exactOptional(),
	activity: StoredActivity,
	skills: z.array(
		z.strictObject({
			plugin: z.string().exactOptional(),
			name: z.string(),
			threadId: z.string().exactOptional(),
		}),
	),
	calls: z.record(z.string(), z.record(z.string(), z.array(Call))),
});

interface CapturedSession
	extends Pick<AgentResult, 'raw' | 'outcome' | 'calls' | 'changes'>, WorldState {
	/** The directory of the raw logs of the entry. */
	readonly logs: string;
}

interface Capture extends Pick<HarnessSessions, 'normalize'> {
	readonly scrub: PathMap;
}

/**
 * Write everything that grades a session. The Harness reads its own formats here once. Its thread
 * histories stay with the raw logs for debugging.
 */
export async function writeEvidence(
	staging: string,
	{
		raw,
		logs,
		outcome: { main, histories, invoked, messages },
		calls,
		changes,
		workspace,
		worlds,
	}: CapturedSession,
	{ normalize, scrub }: Capture,
) {
	const directory = join(logs, HISTORIES);
	await mkdir(directory, { recursive: true });
	await forEachInPool(histories, async ({ id, text }) => {
		await writeFile(join(directory, `${id}.jsonl`), text);
	});

	const scrubbed: History[] = [];
	for (const history of histories) {
		scrubbed.push({ ...history, text: scrub(history.text) });
	}

	const log = await readFile(raw, 'utf8');
	const session: Writable<SessionLogs> = {
		log: scrub(log),
		histories: scrubbed,
	};
	if (typeof main === 'string') session.main = main;

	const { events, threads, gaps, blobs } = normalize(session, toolsOf(calls).toArray());
	const manifest = scrub(
		JSON.stringify({ main, activity: { threads, gaps }, skills: skillsOf(invoked), calls }),
	);
	const { blobs: files, ...parts } = filesOf(staging);
	if (blobs.size > 0) await mkdir(files);
	await settleAll([
		writeFile(parts.events, jsonLines(events)),
		writeFile(parts.messages, scrub(jsonLines(messages))),
		writeDatabases(parts.databases, worlds),
		writeChanges(parts.workspace, workspace, changes),
		writeFile(parts.manifest, manifest),
		forEachInPool(blobs, async ([path, bytes]) => {
			await writeFile(join(staging, path), bytes);
		}),
	]);
}

function jsonLines(values: readonly unknown[]) {
	return values.map(value => `${JSON.stringify(value)}\n`).join('');
}

/** Each Tool that the Session got, also one without a call. */
function toolsOf(calls: AgentResult['calls']) {
	return Object.entries(calls)
		.values()
		.flatMap(([server, listing]) =>
			Object.keys(listing)
				.values()
				.map(tool => ({ server, tool }) satisfies ServerTool),
		);
}

/**
 * The stored view of one Session. A Grader reads the paths of this machine through `restore`. A Judge
 * reads the placeholders.
 */
export async function readEvidence(directory: string, restore: PathMap) {
	const {
		manifest: manifestFile,
		events: eventsFile,
		messages: messagesFile,
	} = filesOf(directory);
	const [manifest, events, messages] = await Promise.all([
		readPart(manifestFile, restore, text => Manifest.parse(JSON.parse(text))),
		readPart(eventsFile, restore, text => decodeLines(text, line => StoredEvent.parse(line))),
		readPart(messagesFile, restore, text =>
			decodeLines(text, line => StoredMessage.parse(line)),
		),
	]);

	const { activity, calls, ...identity } = manifest;
	const dispatches: Dispatch[] = [];
	for (const [server, listing] of Object.entries(calls)) {
		for (const [tool, records] of Object.entries(listing)) {
			for (const call of records) dispatches.push({ ...call, server, tool });
		}
	}

	return {
		...identity,
		messages,
		calls,
		dispatches,
		activity: { ...activity, events: events.map(event => locateBlobs(directory, event)) },
	};
}

/** The stored text of the file is the wire format of this package. Only a defect breaks it. */
async function readPart<Part>(file: string, restore: PathMap, parse: (text: string) => Part) {
	const text = restore(await readFile(file, 'utf8'));

	try {
		return parse(text);
	} catch (error) {
		throw new TypeError(`Invalid session evidence \`${file}\`.`, { cause: error });
	}
}

/** The Store can move. It thus keeps each path relative to the entry. */
export function locateBlobs(directory: string, event: TraceEvent): TraceEvent {
	switch (event.kind) {
		case 'content':
			return event.content.type === 'blob'
				? { ...event, content: locate(directory, event.content) }
				: event;
		case 'completion':
			return typeof event.output === 'undefined'
				? event
				: {
						...event,
						output: event.output.map(part =>
							part.type === 'blob' ? locate(directory, part) : part,
						),
					};
		case 'request':
		case 'agent':
			return event;
	}
}

function locate(directory: string, part: BlobPart) {
	return { ...part, path: join(directory, part.path) } satisfies BlobPart;
}
