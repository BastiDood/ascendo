import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { readLines } from '@ascendo/adapter/lines';
import { copyRedacted } from '@ascendo/adapter/redact';
import { settleAll } from '@ascendo/adapter/settle';
import type { BlobPart, OutputPart, ServerTool, Step, ToolStep } from '@ascendo/core';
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
import type { Redaction } from '#run/leak.ts';
import type { PathMap } from '#run/paths/index.ts';
import { forEachInPool } from '#run/pool/index.ts';
import { SessionDescription } from '#run/session.ts';
import { copyFiles, writeDatabases, type WorldState } from '#run/snapshot.ts';

import { filesOf } from './files.ts';
import { StoredAgent, StoredGap, StoredStep } from './schema.ts';
import { scrubbedNames, scrubbedCalls, scrubRecord, scrubThread } from './scrub.ts';
import { TranscriptBuilder } from './transcript/index.ts';
import { hasGitFile, writtenPaths } from './written.ts';

/** The thread histories of a Session beside its raw log. */
const HISTORIES = '+histories';

export type { EvidenceFiles } from './files.ts';
export { filesOf };
export { AGENT_ORDER, STEP_ORDER } from './schema.ts';
export { StoredAgent, StoredGap, StoredStep };

export type SessionManifest = z.infer<typeof Manifest>;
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
	readonly redaction: Redaction;
	/** Sees each record of the Harness. */
	readonly observe: (record: SessionRecord) => void;
}

/**
 * Keeps the history of each thread with the raw log. The home of the session goes away. Returns the
 * histories with their new files.
 */
export async function keepHistories(
	logs: string,
	credential: string,
	histories: readonly History[],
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
 * each part is, the known gaps, and whether it holds a Git file.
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
	{ normalize, redaction: { directories, identifiers, scrub }, observe }: Capture,
) {
	const session: Writable<SessionLogs> = {
		log: mappedLines.bind(null, raw, directories),
		histories: histories.map(({ id, file, inherited }) => {
			const history: Writable<HistoryLog> = {
				id,
				lines: mappedLines.bind(null, file, directories),
			};
			if (typeof inherited !== 'undefined') history.inherited = inherited;
			return history;
		}),
	};
	if (typeof main !== 'undefined') session.main = main;

	const parts = filesOf(staging);
	const builder = new TranscriptBuilder();
	const { threads, gaps } = await normalize(session, toolsOf(calls).toArray(), {
		record(rawRecord) {
			const record = scrubRecord(rawRecord, identifiers);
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
		threads: threads.map(thread => scrubThread(thread, identifiers)),
		invoked: scrubbedNames(invoked, scrub),
		calls: scrubbedCalls(calls, scrub),
	});
	const written = writtenPaths(changes);
	await settleAll([
		writeFile(
			parts.transcript,
			transcript.values().map(step => `${JSON.stringify(step)}\n`),
		),
		writeDatabases(parts.databases, worlds),
		copyFiles(workspace, parts.workspace, written),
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
	return { ...parts, gaps, hasGitFile: hasGitFile(written) };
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

export async function readManifest(file: string, restore: PathMap) {
	try {
		const raw = await readFile(file, 'utf8');
		const text = restore(raw);
		return Manifest.parse(JSON.parse(text));
	} catch (error) {
		throw new TypeError(`Invalid session evidence \`${file}\`.`, { cause: error });
	}
}

/** Reuse decoded steps for Votes when a Code Grader already needs the Transcript.
 * A Vote alone streams validated lines. Only Code Graders receive absolute blob paths.
 */
export class SessionTranscript {
	readonly #directory;
	readonly #file;
	readonly #restore;
	readonly #votes;
	#steps?: Promise<Step[]>;
	readonly #originals = new Map<Step, Step>();

	constructor(directory: string, file: string, restore: PathMap, votes: boolean) {
		this.#votes = votes;
		this.#directory = directory;
		this.#file = file;
		this.#restore = restore;
	}

	async *lines(shared: boolean) {
		if (!shared) {
			for await (const step of this.#storedSteps()) yield `${JSON.stringify(step)}\n`;
			return;
		}

		const steps = await this.read();
		for (const step of steps) {
			yield `${JSON.stringify(this.#originals.get(step) ?? step)}\n`;
		}
	}

	async read() {
		this.#steps ??= this.#readSteps();
		return await this.#steps;
	}

	async #readSteps() {
		const steps: Step[] = [];
		for await (const stored of this.#storedSteps()) {
			const step = locateBlobs(this.#directory, stored);
			if (this.#votes && stored !== step) {
				this.#originals.set(step, stored);
			}
			steps.push(step);
		}
		return steps;
	}

	async *#storedSteps() {
		try {
			for await (const line of readLines(this.#file)) {
				yield StoredStep.parse(JSON.parse(this.#restore(line)));
			}
		} catch (error) {
			throw new TypeError(`Invalid session evidence \`${this.#file}\`.`, { cause: error });
		}
	}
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
