import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { decodeLines } from '@ascendo/adapter/evidence';
import { readLines } from '@ascendo/adapter/lines';
import { copyRedacted } from '@ascendo/adapter/redact';
import { settleAll } from '@ascendo/adapter/settle';
import type { BlobPart, CallRecord, Dispatch, ServerTool, TraceEvent } from '@ascendo/core';
import type {
	EvidenceSink,
	HarnessSessions,
	HistoryLog,
	History,
	SessionLogs,
} from '@ascendo/core/harness';
import type { JsonValue, Writable } from 'type-fest';
import { z } from 'zod';

import type { AgentResult } from '#run/agent/index.ts';
import { skillsOf } from '#run/invoked.ts';
import type { PathMap } from '#run/paths/index.ts';
import { forEachInPool } from '#run/pool/index.ts';
import { ResponseBlock } from '#run/servers/tools/parse.ts';
import { writeChanges, writeDatabases, type WorldState } from '#run/snapshot.ts';

import { StoredActivity, StoredEvent } from './events.ts';
import { filesOf, type EvidenceFiles } from './files.ts';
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
	/** The kept history of each thread. */
	readonly histories: readonly History[];
}

interface Capture extends Pick<HarnessSessions, 'normalize'> {
	readonly scrub: PathMap;
}

/**
 * Keeps the history of each thread with the raw log. The home of the session goes away. Returns the
 * histories with their new files.
 */
export async function keepHistories(
	logs: string,
	histories: readonly History[],
	credential: string,
) {
	const directory = join(logs, HISTORIES);
	await mkdir(directory, { recursive: true });
	const kept = histories.map(history => ({
		from: history.file,
		history: { ...history, file: join(directory, `${history.id}.jsonl`) },
	}));
	await forEachInPool(kept, async ({ from, history: { file } }) => {
		await copyRedacted({ from, to: file }, credential);
	});
	return kept.map(({ history }) => history);
}

/**
 * Write everything that grades a session. The Harness reads its own formats here once. Returns where
 * each part is.
 */
export async function writeEvidence(
	staging: string,
	{
		raw,
		histories,
		outcome: { main, invoked, messages },
		calls,
		changes,
		workspace,
		worlds,
	}: CapturedSession,
	{ normalize, scrub }: Capture,
) {
	const session: Writable<SessionLogs> = {
		log: () => mappedLines(raw, scrub),
		histories: histories.map(({ id, file, inherited }) => {
			const history: Writable<HistoryLog> = {
				id,
				lines: () => mappedLines(file, scrub),
			};
			if (typeof inherited === 'number') history.inherited = inherited;
			return history;
		}),
	};
	if (typeof main === 'string') session.main = main;

	const parts = filesOf(staging);
	const { threads, gaps } = await writeEvents(
		parts,
		async sink => await normalize(session, toolsOf(calls).toArray(), sink),
	);
	const manifest = scrub(
		JSON.stringify({ main, activity: { threads, gaps }, skills: skillsOf(invoked), calls }),
	);
	await settleAll([
		writeFile(
			parts.messages,
			messages.values().map(message => scrub(jsonLine(message))),
		),
		writeDatabases(parts.databases, worlds),
		writeChanges(parts.workspace, workspace, changes),
		writeFile(parts.manifest, manifest),
	]);
	return parts;
}

/** Each event and each inline file goes to its place at once. None of them stays in memory. */
async function writeEvents<Result>(
	{ events, blobs }: Pick<EvidenceFiles, 'events' | 'blobs'>,
	fill: (sink: EvidenceSink) => Promise<Result>,
) {
	await using file = await open(events, 'w');
	return await fill({
		async event(event) {
			await file.appendFile(jsonLine(event));
		},
		async blob(path, bytes) {
			await mkdir(blobs, { recursive: true });
			await writeFile(join(dirname(blobs), path), bytes);
		},
	});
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

function jsonLine(value: unknown) {
	return `${JSON.stringify(value)}\n`;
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
		readPart(manifestFile, async () =>
			Manifest.parse(JSON.parse(restore(await readFile(manifestFile, 'utf8')))),
		),
		readPart(eventsFile, async () => await readRows(eventsFile, restore, StoredEvent)),
		readPart(messagesFile, async () => await readRows(messagesFile, restore, StoredMessage)),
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
async function readPart<Part>(file: string, read: () => Promise<Part>) {
	try {
		return await read();
	} catch (error) {
		throw new TypeError(`Invalid session evidence \`${file}\`.`, { cause: error });
	}
}

async function readRows<Row>(file: string, restore: PathMap, schema: z.ZodType<Row>) {
	return await Array.fromAsync(
		decodeLines(mappedLines(file, restore), value => schema.parse(value)),
	);
}

async function* mappedLines(file: string, map: PathMap) {
	for await (const line of readLines(file)) yield map(line);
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
		case 'compaction':
			return event;
	}
}

function locate(directory: string, part: BlobPart) {
	return { ...part, path: join(directory, part.path) } satisfies BlobPart;
}
