import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import { logsDirectory, storeDirectory } from '#artifacts.ts';
import type { Message, SkillRun, Trigger, WorkspaceChange } from '#contract/grade.ts';
import { toPosix } from '#posix.ts';

import { ifExists, readJson } from './files.ts';
import { Verdict, type Judged } from './grade/index.ts';
import { scrub, type Locations } from './history/index.ts';
import type { CheckGrade } from './score/index.ts';
import { SessionDescription, statusOf } from './session.ts';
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

const StoredTrigger = z.strictObject({
	plugin: z.string(),
	name: z.string(),
}) satisfies z.ZodType<Trigger>;

const StoredSkillRun = z.strictObject({
	plugin: z.string().exactOptional(),
	name: z.string(),
}) satisfies z.ZodType<SkillRun>;

/** What every reuse reads, so that a cached rerun parses no tool call. */
const StoredSession = z.strictObject({
	session: SessionDescription,
	triggers: z.array(StoredTrigger),
	changes: z.array(Change),
});
export type StoredSession = z.infer<typeof StoredSession>;

/** What only a grade miss reads. */
const StoredTrace = z.strictObject({
	skills: z.array(StoredSkillRun),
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
}) satisfies z.ZodType<CheckGrade>;

/** The outcomes of the `.ts` graders. */
const StoredGrade = z.strictObject({ graders: z.array(Outcome) });
export type StoredGrade = z.infer<typeof StoredGrade>;

/** The votes of one judge, before the vote rule, its weight, and `required` apply. */
const StoredJudgement = z.strictObject({
	verdicts: z.array(Verdict),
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
	readonly #store: string;
	readonly #logs: string;
	readonly #sessions: string;
	readonly #turns: string;
	readonly #kept = new Set<string>();

	constructor(root: string, harness: string) {
		this.#store = storeDirectory(root, harness);
		this.#logs = logsDirectory(root, harness);
		this.#sessions = join(this.#store, 'sessions');
		this.#turns = join(this.#store, 'turns');
	}

	/** Marks a recording, an attempt, a grade, or a judgement that this invocation used, so that `prune` keeps it. */
	keep(directory: string) {
		this.#kept.add(directory);
	}

	/**
	 * The raw log of a recording or an attempt, at the path of its entry below `local/logs/<harness>/`. The
	 * session writes it as it runs, outside the staging directory, so that a session that crashes
	 * still leaves its messages.
	 */
	rawLogOf(entry: string) {
		return join(this.logsOf(entry), 'raw.jsonl');
	}

	/** The directory of the raw logs of an entry, at its path below `local/logs/<harness>/`. */
	logsOf(entry: string) {
		return join(this.#logs, relative(this.#store, entry));
	}

	/**
	 * Deletes every entry that this invocation did not use, and every log whose entry is gone, so
	 * that a committed store holds only what the suite needs. The attempts up to `maxRuns` of each
	 * session key that it used stay too, so that a later invocation that plans more runs reuses them.
	 * Only a complete invocation may prune, because a stopped one used only part of it, and so every
	 * kept entry is on disk.
	 */
	async prune(maxRuns: number) {
		const kept = retainedOf(
			new Set([...this.#kept].map(entry => toPosix(relative(this.#store, entry)))),
			maxRuns,
		);
		const [entries, logs] = await Promise.all([this.#entries(), directoriesBelow(this.#logs)]);
		await Promise.all([
			...staleDirectories(entries, kept).map(async path => await remove(this.#store, path)),
			...staleDirectories(logs, kept).map(async path => await remove(this.#logs, path)),
		]);
	}

	/** Every recording, attempt, grade, and judgement, as POSIX paths relative to `store/`. */
	async #entries() {
		const [turns, keys] = await Promise.all([
			directoriesIn(this.#turns),
			directoriesIn(this.#sessions),
		]);
		const byKey = await Promise.all(keys.map(async key => await directoriesIn(key)));
		const attempts = byKey.flat();
		const steps = await Promise.all(
			attempts.flatMap(attempt =>
				STEPS.map(async step => await directoriesIn(join(attempt, step))),
			),
		);
		return [...turns, ...keys, ...attempts, ...steps.flat()].map(path =>
			toPosix(relative(this.#store, path)),
		);
	}

	/**
	 * The stored session of an attempt, which a later run reuses, when it completed. An errored
	 * session runs again: its error can come from the harness, the API, or the network, and so say
	 * nothing about the case. The run replaces its directory, its grades included.
	 */
	async readCompletedSession(key: string, attempt: number) {
		const file = join(this.attemptDirectory(key, attempt), SESSION);
		const stored = await readJson(file, StoredSession);
		if (typeof stored === 'undefined' || statusOf(stored.session.errors) === 'errored') return;
		return stored;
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
		return join(this.#sessions, key, attempt.toString());
	}

	/** Each turn records once for each session key, which covers its condition. */
	turnDirectory(key: string) {
		return join(this.#turns, key);
	}
}

/**
 * The directories to delete, as POSIX paths relative to one root: for each directory that is not
 * kept, its highest ancestor that holds no kept directory. An unused entry goes as a whole, an
 * unused grade or judgement goes while its attempt stays, and no directory is left empty.
 */
export function staleDirectories(directories: readonly string[], kept: ReadonlySet<string>) {
	const held = new Set([...kept].flatMap(directory => prefixesOf(directory)));
	const roots = directories.flatMap(directory => {
		const root = prefixesOf(directory).find(prefix => !held.has(prefix));
		return typeof root === 'undefined' ? [] : [root];
	});
	return [...new Set(roots)];
}

/**
 * The kept entries, with the same entries of every attempt up to `maxRuns` of each session key that
 * holds one. A session key covers every input of its sessions, and a grade or judgement key every
 * input of its grading, so these entries hold no stale data. A grade or judgement under an older key
 * stays out, since no attempt of this invocation used it.
 */
export function retainedOf(kept: ReadonlySet<string>, maxRuns: number) {
	return new Set(
		[...kept].flatMap(path => {
			// An attempt is `sessions/<key>/<attempt>`, and its entries lie below it.
			const [root, key, attempt, ...rest] = path.split('/');
			return root !== 'sessions' ||
				typeof key === 'undefined' ||
				typeof attempt === 'undefined' ||
				!ATTEMPT.test(attempt)
				? [path]
				: Array.from({ length: maxRuns }, (_, index) =>
						[root, key, String(index + 1), ...rest].join('/'),
					);
		}),
	);
}

/** The directory name of an attempt, which a staging directory never matches. */
const ATTEMPT = /^\d+$/u;

/** `a`, `a/b`, and `a/b/c` for `a/b/c`. */
function prefixesOf(path: string) {
	const parts = path.split('/');
	return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

async function remove(root: string, path: string) {
	await rm(join(root, path), { recursive: true, force: true });
}

/** Every directory below `root`, as POSIX paths relative to it; none when `root` is missing. */
async function directoriesBelow(root: string) {
	const entries = await ifExists(
		async () => await readdir(root, { recursive: true, withFileTypes: true }),
	);
	return (entries ?? []).flatMap(entry =>
		entry.isDirectory() ? [toPosix(relative(root, join(entry.parentPath, entry.name)))] : [],
	);
}

async function directoriesIn(directory: string) {
	const entries = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	return typeof entries === 'undefined'
		? []
		: entries.flatMap(entry => (entry.isDirectory() ? [join(directory, entry.name)] : []));
}

export interface FinishedSession extends WorldState {
	readonly messages: readonly Message[];
	readonly stored: StoredSession;
	readonly trace: StoredTrace;
	/** Every stored file of the attempt is scrubbed of them, so that the store can be committed. */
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
