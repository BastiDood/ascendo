import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import { logsDirectory, storeDirectory } from '#artifacts.ts';
import type { Message, SkillRun, Trigger, WorkspaceChange } from '#contract/grade.ts';

import { ifExists, readJson, writeJson } from './files.ts';
import { generationsAmong, type Generation } from './generation.ts';
import { Score, Verdict, type Judged } from './grade/index.ts';
import { scrub, type Locations } from './history/index.ts';
import { SessionDescription, statusOf } from './session.ts';
import { readDatabase, workspaceOf, writeWorldState, type WorldState } from './snapshot.ts';

const SESSION = 'session.json';
const TRACE = 'trace.json';
const GRADE = 'grade.json';
const JUDGEMENT = 'judgement.json';
const TRANSCRIPT = 'transcript.jsonl';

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
	/** The harness versions that ran the session and recorded the turns that it continues. */
	versions: z.tuple([z.string()], z.string()).readonly(),
	session: SessionDescription,
	triggers: z.array(StoredTrigger),
	changes: z.array(Change),
});
export type StoredSession = z.infer<typeof StoredSession>;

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

/** The votes of one judge, before the vote rule, its weight, and `required` apply. */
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

	constructor(root: string, harness: string) {
		this.#store = storeDirectory(root, harness);
		this.#logs = join(logsDirectory(root), harness);
		this.#sessions = join(this.#store, 'sessions');
		this.#turns = join(this.#store, 'turns');
		this.#plans = join(this.#store, 'plans');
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
	 * The stored session of an attempt, which a later run reuses, when it completed. An errored
	 * session runs again: its error can come from the harness, the API, or the network, and so say
	 * nothing about the case. The run replaces its directory, its grades included.
	 */
	async readCompletedSession(generation: Generation, attempt: number) {
		const file = join(this.attemptDirectory(generation, attempt), SESSION);
		const stored = await readJson(file, StoredSession);
		if (typeof stored === 'undefined' || statusOf(stored.session.errors) === 'errored') return;
		return stored;
	}

	/** The session of a stored attempt wrote its trace, so a missing trace is a broken entry. */
	async readTrace(generation: Generation, attempt: number) {
		const text = await readFile(
			join(this.attemptDirectory(generation, attempt), TRACE),
			'utf8',
		);
		return StoredTrace.parse(JSON.parse(text));
	}

	/** The score of one `.ts` grader with `cache`, before its weight and `required` apply. */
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

	async readPlan(key: string) {
		return await readJson(this.#planFile(key), StoredPlan);
	}

	async writePlan(key: string, runs: number) {
		await mkdir(this.#plans, { recursive: true });
		await writeJson(this.#planFile(key), { runs });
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

	/** Each turn records once for each generation of its chain, whose key covers its condition. */
	turnDirectory(generation: Generation) {
		return generationDirectory(this.#turns, generation);
	}

	/** The numbers of the stored generations of a chain of sessions, in no order. */
	async sessionGenerations(chain: string) {
		return await generationsIn(join(this.#sessions, chain));
	}

	/** The numbers of the stored generations of a chain of turn recordings, in no order. */
	async turnGenerations(chain: string) {
		return await generationsIn(join(this.#turns, chain));
	}

	#planFile(key: string) {
		return join(this.#plans, `${key}.json`);
	}
}

function generationDirectory(kind: string, { chain, number }: Generation) {
	return join(kind, chain, number.toString());
}

async function generationsIn(directory: string) {
	const entries = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	const directories = (entries ?? []).filter(entry => entry.isDirectory());
	return generationsAmong(directories.map(({ name }) => name));
}

export interface FinishedSession extends WorldState {
	readonly messages: readonly Message[];
	readonly stored: StoredSession;
	readonly trace: StoredTrace;
	/** Every stored file of the attempt is scrubbed of them, so that it names no path of the session. */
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
