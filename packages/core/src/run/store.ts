import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import { cacheDirectory, logsDirectory } from '#artifacts.ts';
import type { Message, WorkspaceChange } from '#contract/grade.ts';

import { ifExists, readJson } from './files.ts';
import type { Judged } from './grade/index.ts';
import { scrub, type Locations } from './history/index.ts';
import type { GraderOutcome } from './score/index.ts';
import { SessionDescription } from './session.ts';
import { readDatabase, workspaceOf, writeWorldState, type WorldState } from './snapshot.ts';

const SESSION = 'session.json';
const TRACE = 'trace.json';
const GRADE = 'grade.json';
const JUDGEMENT = 'judgement.json';
const TRANSCRIPT = 'transcript.jsonl';

/** The steps that store their own entries below an attempt. */
const STEPS = ['grades', 'judges'];

// This module wrote the value as JSON, so a read needs no walk of each value.
const StoredJson = z.custom<JsonValue>();

/** `calls[server][tool]`; a fresh run holds whatever the tools returned, which graders must see as JSON. */
export const Calls = z.record(z.string(), z.record(z.string(), z.array(z.json())));

const Change = z.strictObject({
	path: z.string(),
	status: z.enum(['created', 'modified', 'deleted']),
}) satisfies z.ZodType<WorkspaceChange>;

/** What every reuse reads, so that a cached rerun parses no tool call. */
const StoredSession = z.strictObject({
	session: SessionDescription,
	triggers: z.array(z.string()),
	changes: z.array(Change),
});
export type StoredSession = z.infer<typeof StoredSession>;

/** What only a grade miss reads. */
const StoredTrace = z.strictObject({
	skills: z.array(z.string()),
	calls: z.record(z.string(), z.record(z.string(), z.array(StoredJson))),
	servers: z.array(z.string()),
});
export type StoredTrace = z.infer<typeof StoredTrace>;

/** A cache entry that a step reads, or fills in a staging directory that replaces `directory`. */
export interface Entry<Value> {
	readonly directory: string;
	readonly file: string;
	readonly schema: z.ZodType<Value>;
}

const Outcome = z.strictObject({
	id: z.string(),
	weight: z.number(),
	required: z.boolean(),
	score: z.number(),
	rationale: z.string().exactOptional(),
}) satisfies z.ZodType<GraderOutcome>;

/** The outcomes of the `.ts` graders. */
const StoredGrade = z.strictObject({ graders: z.array(Outcome) });
export type StoredGrade = z.infer<typeof StoredGrade>;

/** The votes of one judge, before its weight and `required` apply. */
const StoredJudgement = z.strictObject({
	score: z.number(),
	rationale: z.string(),
	sessions: z.array(
		z.strictObject({ judge: z.string(), vote: z.number(), session: SessionDescription }),
	),
}) satisfies z.ZodType<Judged>;
export type StoredJudgement = z.infer<typeof StoredJudgement>;

const Result = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('text'), text: z.string() }),
	z.strictObject({ type: z.literal('structured'), value: StoredJson }),
	z.strictObject({ type: z.literal('error'), text: z.string() }),
]);

const Part = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('text'), text: z.string() }),
	z.strictObject({ type: z.literal('thinking'), text: z.string() }),
	z.strictObject({
		type: z.literal('tool_use'),
		id: z.string(),
		name: z.string(),
		input: StoredJson,
	}),
	z.strictObject({ type: z.literal('tool_result'), toolUseId: z.string(), result: Result }),
]);

const StoredMessage = z.strictObject({
	role: z.enum(['user', 'assistant']),
	parts: z.array(Part),
}) satisfies z.ZodType<Message>;

export class Store {
	readonly #base: string;
	readonly #logs: string;
	/** Relative to both trees, because the logs mirror the layout of the cache. */
	readonly #kept = new Set<string>();

	constructor(root: string) {
		this.#base = cacheDirectory(root);
		this.#logs = logsDirectory(root);
	}

	/** Marks an attempt, a grade, or a judgement that this invocation used, so that `prune` keeps it. */
	keep(directory: string) {
		this.#kept.add(relative(this.#base, directory));
	}

	/**
	 * Deletes every entry and every log that this invocation did not use, so that a committed cache
	 * holds only what the suite needs. Only a complete invocation may prune, because a stopped one
	 * used only part of it.
	 */
	async prune() {
		await Promise.all(
			[this.#base, this.#logs].map(async base => await pruneTree(base, this.#kept)),
		);
	}

	/** The raw log of a session that runs now; a log of an earlier run of the attempt is replaced. */
	async rawLog(key: string, attempt: number) {
		const file = join(this.#logs, key, attempt.toString(), 'raw.jsonl');
		await mkdir(dirname(file), { recursive: true });
		await rm(file, { force: true });
		return file;
	}

	/** Receives `<vote>.jsonl`; the logs of earlier votes of the judgement are replaced. */
	async voteLogs(key: string, attempt: number, judgement: string) {
		const directory = join(this.#logs, key, attempt.toString(), 'judges', judgement);
		await rm(directory, { recursive: true, force: true });
		await mkdir(directory, { recursive: true });
		return directory;
	}

	async readSession(key: string, attempt: number) {
		return await readJson(join(this.attemptDirectory(key, attempt), SESSION), StoredSession);
	}

	/** The session of a stored attempt wrote its trace, so a missing trace is a broken entry. */
	async readTrace(key: string, attempt: number) {
		const text = await readFile(join(this.attemptDirectory(key, attempt), TRACE), 'utf8');
		return StoredTrace.parse(JSON.parse(text));
	}

	grade(key: string, attempt: number, grade: string) {
		const directory = join(this.attemptDirectory(key, attempt), 'grades', grade);
		return { directory, file: GRADE, schema: StoredGrade } satisfies Entry<StoredGrade>;
	}

	/** The staging directory also receives `<vote>.jsonl`. */
	judgement(key: string, attempt: number, judgement: string) {
		const directory = join(this.attemptDirectory(key, attempt), 'judges', judgement);
		return {
			directory,
			file: JUDGEMENT,
			schema: StoredJudgement,
		} satisfies Entry<StoredJudgement>;
	}

	async readMessages(key: string, attempt: number) {
		const text = await readFile(join(this.attemptDirectory(key, attempt), TRANSCRIPT), 'utf8');
		return text
			.split('\n')
			.filter(line => line !== '')
			.map(line => StoredMessage.parse(JSON.parse(line)));
	}

	async readDatabases(key: string, attempt: number, servers: readonly string[]) {
		const directory = this.attemptDirectory(key, attempt);
		return await Promise.all(
			servers.map(async id => [id, await readDatabase(directory, id)] as const),
		);
	}

	/** What graders and judges read: the final workspace and the normalized transcript. */
	evidence(key: string, attempt: number) {
		const directory = this.attemptDirectory(key, attempt);
		return { transcript: join(directory, TRANSCRIPT), workspace: workspaceOf(directory) };
	}

	attemptDirectory(key: string, attempt: number) {
		return join(this.#base, key, attempt.toString());
	}
}

async function pruneTree(base: string, kept: ReadonlySet<string>) {
	const keys = await directoriesIn(base);
	const attempts = await Promise.all(keys.map(async key => await directoriesIn(key)));
	const entries = await Promise.all(
		attempts.flat().map(async attempt => await entriesOf(base, attempt)),
	);
	const stale = staleDirectories(entries.flat(), kept);
	await Promise.all(
		stale.map(async path => await rm(join(base, path), { recursive: true, force: true })),
	);

	const emptied = await Promise.all(
		keys.map(async key => ({ key, left: await directoriesIn(key) })),
	);
	await Promise.all(
		emptied.flatMap(({ key, left }) =>
			left.length === 0 ? [rm(key, { recursive: true, force: true })] : [],
		),
	);
}

async function entriesOf(base: string, absolute: string) {
	const steps = await Promise.all(
		STEPS.map(async step => await directoriesIn(join(absolute, step))),
	);
	const attempt = relative(base, absolute);
	return [absolute, ...steps.flat()].map(
		path => ({ path: relative(base, path), attempt }) satisfies CacheEntry,
	);
}

async function directoriesIn(directory: string) {
	const entries = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	return typeof entries === 'undefined'
		? []
		: entries.flatMap(entry => (entry.isDirectory() ? [join(directory, entry.name)] : []));
}

/** An unused attempt goes as a whole; a grade or a judgement goes when its attempt stays but nothing used it. */
export function staleDirectories(entries: readonly CacheEntry[], kept: ReadonlySet<string>) {
	return entries.flatMap(({ path, attempt }) =>
		!kept.has(path) && (path === attempt || kept.has(attempt)) ? [path] : [],
	);
}

export interface CacheEntry {
	readonly path: string;
	/** The attempt directory that holds the entry, or the entry itself for an attempt. */
	readonly attempt: string;
}

export interface FinishedSession extends WorldState {
	readonly messages: readonly Message[];
	readonly stored: StoredSession;
	readonly trace: StoredTrace;
	/** Every stored file of the attempt is scrubbed of them, so that the cache can be committed. */
	readonly locations: Locations;
}

export async function writeSession(
	staging: string,
	{ messages, stored, trace, locations, ...state }: FinishedSession,
) {
	const transcript = messages.map(message => `${JSON.stringify(message)}\n`).join('');
	await Promise.all([
		writeFile(join(staging, TRANSCRIPT), scrub(transcript, locations)),
		writeFile(join(staging, SESSION), scrub(jsonOf(stored), locations)),
		writeFile(join(staging, TRACE), scrub(jsonOf(trace), locations)),
		writeWorldState(staging, state),
	]);
}

function jsonOf(value: StoredSession | StoredTrace) {
	return `${JSON.stringify(value, null, '\t')}\n`;
}
