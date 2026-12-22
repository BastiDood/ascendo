import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { decodeLines } from '@ascendo/adapter/evidence';
import { readLines } from '@ascendo/adapter/lines';
import { copyRedacted } from '@ascendo/adapter/redact';
import { settleAll } from '@ascendo/adapter/settle';
import type { BlobPart, CallRecord, OutputPart, ServerTool, Step, ToolStep } from '@ascendo/core';
import type {
	HarnessSessions,
	HistoryLog,
	History,
	SessionLogs,
	SessionRecord,
} from '@ascendo/core/harness';
import type { Writable } from 'type-fest';
import { z } from 'zod';

import type { AgentResult } from '#run/agent/index.ts';
import type { PathMap } from '#run/paths/index.ts';
import { forEachInPool } from '#run/pool/index.ts';
import { RecordedResult } from '#run/servers/tools/parse.ts';
import { SessionDescription } from '#run/session.ts';
import { writeChanges, writeDatabases, type WorldState } from '#run/snapshot.ts';
import { TranscriptBuilder } from '#run/transcript/index.ts';

import { filesOf } from './files.ts';
import { StoredAgent, StoredGap, StoredStep } from './schema.ts';

/** The thread histories of a Session beside its raw log. */
const HISTORIES = '+histories';

export { filesOf } from './files.ts';

const Manifest = z.strictObject({
	session: SessionDescription,
	main: z.string().exactOptional(),
	servers: z.array(z.string()),
	agents: z.array(StoredAgent),
	gaps: z.array(StoredGap),
});

interface CapturedSession
	extends Pick<AgentResult, 'raw' | 'session' | 'outcome' | 'calls' | 'changes'>, WorldState {
	/** The kept history of each thread. */
	readonly histories: readonly History[];
}

interface Capture extends Pick<HarnessSessions, 'normalize'> {
	readonly scrub: PathMap;
	/** Sees each record of the Harness. */
	readonly observe: (record: SessionRecord) => void;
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
 * each part is and the known gaps.
 */
export async function writeEvidence(
	staging: string,
	{
		raw,
		session: described,
		histories,
		outcome: { main, invoked },
		calls,
		changes,
		workspace,
		worlds,
	}: CapturedSession,
	{ normalize, scrub, observe }: Capture,
) {
	const session: Writable<SessionLogs> = {
		log: mappedLines.bind(null, raw, scrub),
		histories: histories.map(({ id, file, inherited }) => {
			const history: Writable<HistoryLog> = {
				id,
				lines: mappedLines.bind(null, file, scrub),
			};
			if (typeof inherited === 'number') history.inherited = inherited;
			return history;
		}),
	};
	if (typeof main === 'string') session.main = main;

	const parts = filesOf(staging);
	const builder = new TranscriptBuilder();
	const { threads, gaps } = await normalize(session, toolsOf(calls).toArray(), {
		record(record) {
			observe(record);
			builder.add(record);
		},
		// No inline file stays in memory.
		async blob(path, bytes) {
			await mkdir(parts.blobs, { recursive: true });
			await writeFile(join(dirname(parts.blobs), path), bytes);
		},
	});

	const { transcript, agents } = builder.finish({
		main,
		threads,
		// The Harness reads scrubbed logs. Neither of these comes from them.
		invoked: scrubbedNames(invoked, scrub),
		calls: scrubbedCalls(calls, scrub),
	});
	await settleAll([
		writeFile(
			parts.transcript,
			transcript.values().map(step => `${JSON.stringify(step)}\n`),
		),
		writeDatabases(parts.databases, worlds),
		writeChanges(parts.workspace, workspace, changes),
		writeFile(
			parts.manifest,
			JSON.stringify({
				session: { ...described, errors: described.errors.map(scrub) },
				main,
				servers: Object.keys(calls),
				agents,
				gaps,
			}),
		),
	]);
	return { ...parts, gaps };
}

/** Each Tool that the Session got. This includes a Tool without a call. */
function toolsOf(calls: AgentResult['calls']) {
	return Object.entries(calls)
		.values()
		.flatMap(([server, listing]) =>
			Object.keys(listing)
				.values()
				.map(tool => ({ server, tool }) satisfies ServerTool),
		);
}

function* scrubbedNames(invoked: AgentResult['outcome']['invoked'], scrub: PathMap) {
	for (const run of invoked) yield { ...run, name: scrub(run.name) };
}

function scrubbedCalls(calls: AgentResult['calls'], scrub: PathMap) {
	const servers: Record<string, Record<string, CallRecord<unknown, unknown>[]>> = {};
	for (const [server, listing] of Object.entries(calls)) {
		const tools: Record<string, CallRecord<unknown, unknown>[]> = {};
		for (const [tool, records] of Object.entries(listing)) {
			tools[tool] = scrubbedRecords(records, scrub).toArray();
		}
		servers[server] = tools;
	}
	return servers;
}

function* scrubbedRecords(records: Iterable<CallRecord<unknown, unknown>>, scrub: PathMap) {
	for (const { input, result, ...call } of records) {
		yield {
			...call,
			input: withTexts(input, scrub),
			result: RecordedResult.parse(withTexts(result, scrub)),
		} satisfies CallRecord<unknown, unknown>;
	}
}

/** The JSON value with every text and every key mapped. */
// oxlint-disable-next-line slopstopper/no-unknown-returns -- the value of a tool can have any shape
function withTexts(value: unknown, map: PathMap): unknown {
	if (typeof value === 'string') return map(value);
	if (Array.isArray(value)) return value.map(item => withTexts(item, map));
	return typeof value !== 'object' || value === null
		? value
		: Object.fromEntries(
				Object.entries(value).map(([key, item]) => [map(key), withTexts(item, map)]),
			);
}

/**
 * The stored view of one Session. A Grader reads the paths and the names of this machine through
 * `restore`.
 */
export async function readEvidence(directory: string, restore: PathMap) {
	const { manifest: manifestFile, transcript: transcriptFile } = filesOf(directory);
	const [manifest, transcript] = await Promise.all([
		readPart(manifestFile, async () => {
			const value: unknown = JSON.parse(restore(await readFile(manifestFile, 'utf8')));
			return Manifest.parse(value);
		}),
		readPart(
			transcriptFile,
			async () =>
				await Array.fromAsync(
					decodeLines(mappedLines(transcriptFile, restore), value =>
						locateBlobs(directory, StoredStep.parse(value)),
					),
				),
		),
	]);
	return { ...manifest, transcript };
}

/** The stored text of the file is the wire format of this package. Only a defect breaks it. */
async function readPart<Part>(file: string, read: () => Promise<Part>) {
	try {
		return await read();
	} catch (error) {
		throw new TypeError(`Invalid session evidence \`${file}\`.`, { cause: error });
	}
}

/** The stored lines of a file as a reader on this machine sees them. */
export async function* restoredLines(file: string, restore: PathMap) {
	for await (const line of mappedLines(file, restore)) yield `${line}\n`;
}

async function* mappedLines(file: string, map: PathMap) {
	for await (const line of readLines(file)) yield map(line);
}

/** The Store can move. It thus keeps each path relative to the entry. */
export function locateBlobs(directory: string, step: Step): Step {
	switch (step.type) {
		case 'attachment':
			return step.file.type === 'blob'
				? { ...step, file: locate(directory, step.file) }
				: step;
		case 'tool': {
			const { output = [], shown = [] } = step;
			if (!hasBlob(output) && !hasBlob(shown)) return step;

			const located: Writable<ToolStep> = { ...step };
			if (output.length > 0) located.output = locateParts(directory, output);
			if (shown.length > 0) located.shown = locateParts(directory, shown);
			return located;
		}
		case 'message':
		case 'thinking':
		case 'compaction':
			return step;
	}
}

function hasBlob(parts: readonly OutputPart[]) {
	return parts.some(({ type }) => type === 'blob');
}

function locateParts(directory: string, parts: readonly OutputPart[]) {
	return parts.map(part => (part.type === 'blob' ? locate(directory, part) : part));
}

function locate(directory: string, part: BlobPart) {
	return { ...part, path: join(directory, part.path) } satisfies BlobPart;
}
