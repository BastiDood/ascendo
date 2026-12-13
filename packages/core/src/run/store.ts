import type { Dirent } from 'node:fs';
import { link, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import type { ExcerptId } from '#adapter/harness.ts';
import { logsDirectory, storeDirectory } from '#artifacts.ts';
import type { Message, SkillRun, WorkspaceChange } from '#contract/grade.ts';

import type { Condition } from './condition.ts';
import { ifExists, move, readJson, removeTree, writeJson } from './files.ts';
import {
	numbersAmong,
	ObservedDigests,
	StoredDisclosure,
	StoredPessimization,
	type Generation,
	type Reuse,
	type StoredAttempt,
	type StoredGeneration,
} from './generation.ts';
import { Score, Verdict, type Judged } from './grade/index.ts';
import { readRecordingMeta, replaceLocations, type Locations } from './history/index.ts';
import { forEachInPool } from './pool/index.ts';
import { SessionDescription, statusOf } from './session.ts';
import { readDatabase, workspaceOf, writeWorldState, type WorldState } from './snapshot.ts';

const SESSION = 'session.json';
const TRACE = 'trace.json';
const GRADE = 'grade.json';
const JUDGEMENT = 'judgement.json';
const TRANSCRIPT = 'transcript.jsonl';
const PLAN = '.json';
const MARK = 'mark';

// This module wrote the value as JSON. A read thus needs no walk of each value.
const StoredJson = z.custom<JsonValue>();

/** `calls[server][tool]`; a fresh run holds whatever the tools returned, which graders must see as JSON. */
export const Calls = z.record(z.string(), z.record(z.string(), z.array(z.json())));

const Change = z.strictObject({
	path: z.string(),
	status: z.enum(['created', 'modified', 'deleted']),
}) satisfies z.ZodType<WorkspaceChange>;

const StoredSkillRun = z.strictObject({
	plugin: z.string().exactOptional(),
	name: z.string(),
}) satisfies z.ZodType<SkillRun>;

/** What every reuse reads, so that a cached rerun parses no tool call. */
const StoredSession = z.strictObject({
	/** The harness versions that ran the session and recorded the turns that it continues. */
	versions: z.tuple([z.string()], z.string()).readonly(),
	session: SessionDescription,
	/** The excerpts that fired, which the report names after the triggers of the case. */
	triggers: z.array(
		z.templateLiteral([
			z.string(),
			':',
			z.enum(['file', 'front', 'body']),
			':',
			z.string(),
		]) satisfies z.ZodType<ExcerptId>,
	),
	changes: z.array(Change),
	/** What the session observed of its plugins, which the lookup of its generation checks. */
	observed: ObservedDigests,
	/** Each plugin that the session observed whole. Each entry gives the reason. A call or a line of an output that caused it is its cause. */
	pessimized: z.array(StoredPessimization).readonly(),
	/** Each mention of scripts that `dangerouslyDeclaredReads` declares in the session. */
	disclosed: z.array(StoredDisclosure).readonly(),
});
export type StoredSession = z.infer<typeof StoredSession>;

/** A stored attempt of a chain of sessions with its session when it completed. */
export interface StoredSessionAttempt extends StoredAttempt {
	readonly attempt: number;
	readonly session?: StoredSession;
}

/** What only a `.ts` grader that runs reads. */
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

/** The votes of one judge before the vote rule, its weight, and `required` apply. */
const StoredJudgement = z.strictObject({
	/** The version of the judge harness that cast the votes. */
	version: z.string(),
	verdicts: z.array(Verdict),
	sessions: z.array(
		z.strictObject({ judge: z.string(), vote: z.number(), session: SessionDescription }),
	),
}) satisfies z.ZodType<Judged>;
export type StoredJudgement = z.infer<typeof StoredJudgement>;

/** The planned runs of each case of a role. */
const StoredPlan = z.strictObject({ runs: z.int().positive() });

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
	readonly #plans: string;
	/**
	 * Where each entry is written before it moves into place. No listing of the entries thus sees
	 * an interrupted write.
	 */
	readonly staging: string;

	constructor(root: string, harness: string) {
		this.#store = storeDirectory(root, harness);
		this.#logs = join(logsDirectory(root), harness);
		this.#sessions = join(this.#store, 'sessions');
		this.#turns = join(this.#store, 'turns');
		this.#plans = join(this.#store, 'plans');
		this.staging = join(this.#store, 'staging');
	}

	/**
	 * The raw log of a recording or an attempt at the path of its entry below
	 * `local/logs/<harness>/`. The session writes it as it runs. It lies outside the staging
	 * directory, so that a session that crashes still leaves its messages.
	 */
	rawLogOf(entry: string) {
		return join(this.logsOf(entry), 'raw.jsonl');
	}

	/** The session of a stored attempt wrote its trace. A missing trace is thus a broken entry. */
	async readTrace(generation: Generation, attempt: number) {
		const text = await readFile(
			join(this.attemptDirectory(generation, attempt), TRACE),
			'utf8',
		);
		return StoredTrace.parse(JSON.parse(text));
	}

	/** The score of one `.ts` grader with `cache` before its weight and `required` apply. */
	grade(generation: Generation, attempt: number, grade: string) {
		const directory = join(this.attemptDirectory(generation, attempt), 'grades', grade);
		return { directory, file: GRADE, schema: Score } satisfies Entry<Score>;
	}

	judgement(generation: Generation, attempt: number, judgement: string) {
		const directory = join(this.attemptDirectory(generation, attempt), 'judges', judgement);
		return {
			directory,
			file: JUDGEMENT,
			schema: StoredJudgement,
		} satisfies Entry<StoredJudgement>;
	}

	/**
	 * Stores the plan of `key` unless one is stored. It returns the runs of the stored plan. Nothing
	 * replaces a stored plan. An invocation reads it without a lock. Its key covers the marks of the
	 * generations whose first waves it sizes. `--refresh` thus stores its plan under a new key. Two
	 * invocations can size the same generations at once. The plan of the first one stays. Both then
	 * plan its runs. A link publishes the whole file or none.
	 */
	async writePlan(key: string, runs: number) {
		const staged = join(this.staging, crypto.randomUUID());
		await Promise.all([
			mkdir(this.#plans, { recursive: true }),
			mkdir(this.staging, { recursive: true }),
		]);
		try {
			await writeJson(staged, { runs });
			try {
				await link(staged, this.#planFile(key));
			} catch (error) {
				if (!Error.isError(error) || !('code' in error) || error.code !== 'EEXIST') {
					throw error;
				}
				// A stored plan that fails its schema stays. Each invocation then plans its own runs.
				const stored = await this.readPlan(key);
				return stored?.runs ?? runs;
			}
			return runs;
		} finally {
			await removeTree(staged);
		}
	}

	async readPlan(key: string) {
		return await readJson(this.#planFile(key), StoredPlan);
	}

	#planFile(key: string) {
		return join(this.#plans, `${key}${PLAN}`);
	}

	async readMessages(generation: Generation, attempt: number) {
		const text = await readFile(
			join(this.attemptDirectory(generation, attempt), TRANSCRIPT),
			'utf8',
		);
		return text
			.split('\n')
			.filter(line => line !== '')
			.map(line => StoredMessage.parse(JSON.parse(line)));
	}

	async readDatabases(generation: Generation, attempt: number, servers: readonly string[]) {
		const directory = this.attemptDirectory(generation, attempt);
		return await Promise.all(
			servers.map(async id => [id, await readDatabase(directory, id)] as const),
		);
	}

	/** What graders and judges read: the final workspace and the normalized transcript. */
	evidence(generation: Generation, attempt: number) {
		const directory = this.attemptDirectory(generation, attempt);
		return { transcript: join(directory, TRANSCRIPT), workspace: workspaceOf(directory) };
	}

	attemptDirectory(generation: Generation, attempt: number) {
		return join(generationDirectory(this.#sessions, generation), attempt.toString());
	}

	/** The directory of every chain of sessions and of turns with its kind. */
	async listChains() {
		const [sessions, turns] = await Promise.all([
			entriesOf(this.#sessions),
			entriesOf(this.#turns),
		]);
		return chainsAmong([
			{ kind: 'sessions', directory: this.#sessions, entries: sessions },
			{ kind: 'turns', directory: this.#turns, entries: turns },
		]);
	}

	/** The entries that an interrupted write left in the staging directory. */
	async listStaging() {
		const entries = await entriesOf(this.staging);
		return entries.values().map(({ name }) => join(this.staging, name));
	}

	/** The file of each stored plan by its key. */
	async listPlans() {
		const entries = await entriesOf(this.#plans);
		return entries
			.values()
			.filter(({ name }) => name.endsWith(PLAN))
			.map(({ name }) => ({
				key: name.slice(0, -PLAN.length),
				file: join(this.#plans, name),
			}));
	}

	/** Each turn records once for each generation of its chain, whose key covers its condition. */
	turnDirectory(generation: Generation) {
		return generationDirectory(this.#turns, generation);
	}

	/**
	 * The stored generations of a chain of sessions in no order. They hold what each attempt
	 * observed. An errored attempt counts too: it ran and may have read an excerpt before it failed.
	 */
	async sessionGenerations(chain: string) {
		const directory = this.sessionChain(chain);
		const generations = numbersAmong(await entriesOf(directory));
		return await Promise.all(
			generations.map(async number => {
				const generation = join(directory, number.toString());
				return {
					number,
					attempts: await readAttempts(generation, await entriesOf(generation)),
				} satisfies StoredGeneration;
			}),
		);
	}

	/** The stored attempts of a generation of sessions, except those whose completed session is known. */
	async attemptsOf(generation: Generation, known: ReadonlyMap<number, StoredSession>) {
		const directory = generationDirectory(this.#sessions, generation);
		const entries = await entriesOf(directory);
		return await readAttempts(
			directory,
			entries.values().filter(({ name }) => !known.has(Number(name))),
		);
	}

	/** The mark of a generation of sessions. It is absent until the first grant of the chain writes it. */
	async readMark(generation: Generation) {
		const file = join(generationDirectory(this.#sessions, generation), MARK);
		return await ifExists(async () => await readFile(file, 'utf8'));
	}

	/** Writes a new random mark into a generation of sessions. A reader never sees half of it. */
	async writeMark(generation: Generation) {
		const mark = crypto.randomUUID();
		const directory = generationDirectory(this.#sessions, generation);
		const staged = join(this.staging, crypto.randomUUID());
		await Promise.all([
			mkdir(directory, { recursive: true }),
			mkdir(this.staging, { recursive: true }),
		]);
		await writeFile(staged, mark);
		await move(staged, join(directory, MARK));
		return mark;
	}

	/**
	 * The stored generations of a chain of turn recordings in no order. Each holds the `meta.json`
	 * of its one recording.
	 */
	async turnGenerations(chain: string) {
		const directory = this.turnChain(chain);
		const generations = numbersAmong(await entriesOf(directory));
		return await Promise.all(
			generations.map(async number => {
				const meta = await readRecordingMeta(join(directory, number.toString()));
				const recording =
					typeof meta === 'undefined'
						? { completed: false }
						: { completed: true, observed: meta.observed };
				return { number, meta, attempts: [recording] };
			}),
		);
	}

	/** Deletes every stored generation of a chain of sessions, so that `--refresh` replaces its evidence. */
	async clearSessions(chain: string) {
		await this.#clear(this.sessionChain(chain));
	}

	/** The directory of a chain of sessions, which holds its generations. */
	sessionChain(chain: string) {
		return join(this.#sessions, chain);
	}

	/** Deletes every stored recording of a chain of turns, so that `--refresh` records it again. */
	async clearTurns(chain: string) {
		await this.#clear(this.turnChain(chain));
	}

	/** The directory of the chain stays. Only its generations go. */
	async #clear(chain: string) {
		const generations = numbersAmong(await entriesOf(chain));
		await this.delete(generations.map(number => join(chain, number.toString())));
	}

	/**
	 * Deletes the entries at the given paths with their raw logs. Every deletion of an entry that
	 * no new entry replaces passes through here. Each entry first moves into the staging directory.
	 * No listing thus sees half of one. Windows refuses to move a directory that holds an open file.
	 * The caller thus holds a lock that every reader of the entries takes. It deletes as many entries
	 * at once as the machine runs in parallel. Thousands of stale entries thus never wait in the
	 * libuv threadpool at once.
	 */
	async delete(entries: Iterable<string>) {
		await mkdir(this.staging, { recursive: true });
		await forEachInPool(entries, async entry => {
			const deleting = join(this.staging, crypto.randomUUID());
			await move(entry, deleting);
			await Promise.all([removeTree(deleting), removeTree(this.logsOf(entry))]);
		});
	}

	/** The directory of the raw logs of an entry at its path below `local/logs/<harness>/`. */
	logsOf(entry: string) {
		return join(this.#logs, relative(this.#store, entry));
	}

	/** The directory of a chain of turns, which holds its recordings. */
	turnChain(chain: string) {
		return join(this.#turns, chain);
	}
}

/** The entries of the directory of each kind of chain. */
interface ChainKind {
	readonly kind: 'sessions' | 'turns';
	readonly directory: string;
	readonly entries: Iterable<Dirent>;
}

function* chainsAmong(kinds: Iterable<ChainKind>) {
	for (const { kind, directory, entries } of kinds) {
		for (const entry of entries) {
			if (entry.isDirectory()) yield { kind, directory: join(directory, entry.name) };
		}
	}
}

function generationDirectory(kind: string, { chain, number }: Generation) {
	return join(kind, chain, number.toString());
}

async function readAttempts(generation: string, entries: Iterable<Dirent>) {
	const attempts = numbersAmong(entries);
	return await Promise.all(
		attempts.map(
			async attempt => await readAttempt(join(generation, attempt.toString()), attempt),
		),
	);
}

/** The entries of `directory` with their file types; none when it is missing. */
async function entriesOf(directory: string) {
	const entries = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	return entries ?? [];
}

/** An attempt whose `session.json` is unreadable observed something unknown, which no generation reuses. */
async function readAttempt(directory: string, attempt: number) {
	const session = await readJson(join(directory, SESSION), StoredSession);
	if (typeof session === 'undefined') {
		return { attempt, completed: false } satisfies StoredSessionAttempt;
	}

	const { observed } = session;
	return statusOf(session.session.errors) === 'errored'
		? ({ attempt, completed: false, observed } satisfies StoredSessionAttempt)
		: ({ attempt, completed: true, observed, session } satisfies StoredSessionAttempt);
}

export interface FinishedSession extends WorldState {
	readonly messages: readonly Message[];
	readonly stored: StoredSession;
	readonly trace: StoredTrace;
	/** Every stored file of the attempt is scrubbed of them, so that it names no path of the session. */
	readonly locations: Locations;
}

/** The stored session as a later invocation reads it back. A fresh run then reports the same data as its reuse. */
export async function writeSession(
	staging: string,
	{ messages, stored, trace, locations, ...state }: FinishedSession,
) {
	const transcript = messages.map(message => `${JSON.stringify(message)}\n`).join('');
	const session = replaceLocations(jsonOf(stored), locations);
	await Promise.all([
		writeFile(join(staging, TRANSCRIPT), replaceLocations(transcript, locations)),
		writeFile(join(staging, SESSION), session),
		writeFile(join(staging, TRACE), replaceLocations(jsonOf(trace), locations)),
		writeWorldState(staging, state),
	]);
	return StoredSession.parse(JSON.parse(session));
}

function jsonOf(value: StoredSession | StoredTrace) {
	return `${JSON.stringify(value, null, '\t')}\n`;
}

/**
 * The generation of a chain of sessions that every attempt of the chain uses in an invocation. It
 * holds the stored session of each attempt that completed, which a later run reuses. An errored
 * session runs again. Its error can come from the harness, the API, or the network. It thus says
 * nothing about the case. The run replaces its directory, its grades included.
 */
export interface ChainGeneration {
	readonly case: string;
	readonly condition: Condition;
	readonly generation: Generation;
	/**
	 * The random ID of the generation. Another invocation can delete the generation between two
	 * waves and start one of the same number. Its mark then differs.
	 */
	readonly mark: string;
	/** Why the invocation reused the stored attempts of the generation or ran them again. */
	readonly reuse: Reuse;
	readonly sessions: ReadonlyMap<number, StoredSession>;
}
