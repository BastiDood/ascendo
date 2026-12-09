import { join, relative } from 'node:path';

import type { JsonValue } from 'type-fest';

import type { Spell } from '#adapter/harness.ts';
import type { GradeContext } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';
import { toPosix } from '#posix.ts';

import { namedTriggers, skillsOf, triggersOf } from './agent/invoked.ts';
import type { Condition } from './condition.ts';
import { restoreDatabase } from './database.ts';
import { digestValue } from './digest/index.ts';
import { turnKey, type Judge, type Case, type NamedGrader, type Turn } from './discover/index.ts';
import { readJson, readUnless, replaceDirectory, writeJson } from './files.ts';
import {
	chooseGeneration,
	digestObserved,
	type Generation,
	type ObservedDigests,
	type Reuse,
} from './generation.ts';
import {
	castJudge,
	checkGrader,
	checkOutcome,
	judgeOutcome,
	resolveJudge,
	SharedEvidence,
	SYSTEM_PROMPT,
	type GradedRun,
} from './grade/index.ts';
import { locationsOf, scrubbedCauses } from './history/index.ts';
import { nameOf, sessionPathsOf, type SessionPaths } from './homes.ts';
import type { Invocation } from './invocation.ts';
import {
	chainKey,
	launch,
	ownOverrides,
	sessionKey,
	startAfter,
	worldStart,
	type Launched,
	type Start,
} from './launch.ts';
import { observeSession, type Pessimization } from './observe/index.ts';
import { unionOf } from './pin/index.ts';
import type { AttemptJob, Chain, TurnJob } from './plan/index.ts';
import { pessimizationsOf, type FinishedRun } from './report.ts';
import { FIRST_WAVE, scoreRun } from './score/index.ts';
import { statusOf } from './session.ts';
import { settleAll, settledValue } from './settle.ts';
import { isStale, sortVersions, type RunVersions } from './stale.ts';
import {
	Calls,
	writeSession,
	type Entry,
	type StoredSession,
	type StoredSessionAttempt,
} from './store.ts';
import { createTranscript, suiteCalls } from './transcript.ts';

/** What one attempt shares between its grading steps. */
interface Graded {
	readonly invocation: Invocation;
	readonly job: AttemptJob<Case>;
	readonly generation: Generation;
	/** The session key of the generation. */
	readonly key: string;
	readonly run: GradedRun;
	/** The session ran now, so that its directory holds no grade yet. */
	readonly fresh: boolean;
}

/**
 * Holds the lock of the chain of the attempt from the read of its generation until its session and
 * grades are stored. It takes the lock only after the turn that the attempt continues recorded. It
 * thus never waits for a lock while it holds one.
 */
export async function runAttempt(invocation: Invocation, job: AttemptJob<Case>) {
	const { start, chain } = await chainOf(invocation, job);
	using held = await invocation.generations.hold(
		chain,
		async last => await generationOf(invocation, chain, job, last),
	);
	const { generation, sessions } = held.value;
	const key = sessionKey(generation);

	const { store } = invocation;
	const cachedSession = sessions.get(job.attempt);
	const {
		session,
		versions: ran,
		triggers,
		changes,
		observed,
		pessimized,
	} = cachedSession ??
	(await invocation.homes.run(
		key,
		async paths =>
			await invocation.scheduler.run(
				job.priority,
				async () => await runAttemptSession(invocation, job, { generation, start, paths }),
			),
	));

	const { case: evalCase, condition, attempt } = job;
	const graded: Graded = {
		invocation,
		job,
		generation,
		key,
		run: { case: evalCase.id, condition, attempt },
		fresh: typeof cachedSession === 'undefined',
	};
	const { graders, judgeSessions, judgeVersions } = await gradeAttempt(graded, changes);

	const { score, passed } = scoreRun(graders);
	const status = statusOf(session.errors);
	const versions = { run: ran, judge: judgeVersions } satisfies RunVersions;
	const { observed: seen, pessimized: warned } = await seenWithTurns(invocation, job.turn, {
		observed,
		pessimized,
	});

	return {
		case: evalCase.id,
		condition,
		attempt,
		status,
		reused: !graded.fresh,
		versions,
		stale: isStale(versions, invocation.versions),
		score,
		passed,
		triggers: namedTriggers(triggers, evalCase.triggers, invocation.settings.run.harness),
		graders,
		changes,
		session,
		observed: seen,
		pessimized: warned,
		judgeSessions,
		directory: toPosix(relative(invocation.root, store.attemptDirectory(generation, attempt))),
	} satisfies FinishedRun;
}

/** What a session observed of its plugins. */
interface Seen {
	readonly observed: ObservedDigests;
	readonly pessimized: readonly Pessimization[];
}

/**
 * What the session observed, together with what the recordings of the turns that it continues
 * observed. These turns put their reads into the context of the session, so that a pin depends on
 * them too. Each warning of a turn names the turn. Its call is not in the transcript of the run.
 */
async function seenWithTurns(
	{ recordings }: Invocation,
	turn: TurnJob<Turn> | undefined,
	{ observed, pessimized }: Seen,
) {
	const jobs: TurnJob<Turn>[] = [];
	for (let job = turn; typeof job !== 'undefined'; job = job.parent) jobs.push(job);
	const recorded = await Promise.all(
		jobs.map(async job => ({ turn: turnKey(job.turn), recording: await recordings.get(job) })),
	);
	return {
		observed: unionOf([observed, ...recorded.map(({ recording }) => recording.observed)]),
		pessimized: pessimizationsOf(
			pessimized,
			recorded.map(({ turn: key, recording }) => ({
				turn: key,
				pessimized: recording.pessimized,
			})),
		),
	};
}

/** The mark of the generation that the first wave of a chain read. */
export async function markOf(invocation: Invocation, chain: Chain<Case>) {
	const { chain: key } = await chainOf(invocation, chain);
	const read = invocation.generations.last(key);
	if (typeof read === 'undefined') throw new TypeError(`No attempt read chain ${key}.`);

	return read.mark;
}

/** The start that the sessions of a chain share and the chain key. */
async function chainOf(invocation: Invocation, { case: evalCase, condition, turn }: Chain<Case>) {
	const start =
		typeof turn === 'undefined'
			? worldStart(invocation.starts, evalCase, evalCase.world)
			: startAfter(turn, await invocation.recordings.get(turn));
	return { start, chain: caseChainKey(invocation, { case: evalCase, condition }, start) };
}

/** The chain key of the sessions of a case in a condition from `start`. */
export function caseChainKey(
	invocation: Pick<Invocation, 'settings' | 'servers' | 'plugins'>,
	{
		case: { id, prompt, overrides, plugins },
		condition,
	}: Pick<Chain<Case>, 'case' | 'condition'>,
	{ digest, world }: Pick<Start, 'digest' | 'world'>,
) {
	return chainKey(
		invocation,
		condition,
		{ digest, world, plugins },
		{
			case: id,
			prompt,
			overrides: ownOverrides(overrides, invocation.settings.run.harness),
		},
	);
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

/**
 * The generation that every attempt of a chain uses in this invocation. It holds the completed
 * sessions of the generation. The first grant of the lock of the chain chooses it. `--force` deletes
 * every stored generation first. Each later grant reads the other attempts of the same generation.
 * Another invocation can have completed more of them in between. A completed session that the
 * invocation knows stays as it is.
 */
async function generationOf(
	{ store, force, digests }: Invocation,
	chain: string,
	{ case: { id }, condition }: Pick<Chain<Case>, 'case' | 'condition'>,
	last: ChainGeneration | undefined,
) {
	if (typeof last !== 'undefined') {
		const mark = await store.readMark(last.generation);
		if (mark !== last.mark) throw new ReplacedGenerationError(last);

		const attempts = await store.attemptsOf(last.generation, last.sessions);
		const sessions = addCompleted(new Map(last.sessions), attempts);
		return { ...last, sessions } satisfies ChainGeneration;
	}

	if (force) await store.clearSessions(chain);
	const stored = force ? [] : await store.sessionGenerations(chain);
	const minimum = minimumAttemptsOf(condition);
	const { number, reuse } = chooseGeneration(stored, { force, minimum, digests });
	const chosen = stored.find(({ number: own }) => own === number);
	const generation = { chain, number } satisfies Generation;
	return {
		case: id,
		condition,
		generation,
		mark: (await store.readMark(generation)) ?? (await store.writeMark(generation)),
		reuse,
		sessions: addCompleted(new Map<number, StoredSession>(), chosen?.attempts ?? []),
	} satisfies ChainGeneration;
}

/** Adds the stored session of each completed attempt by its number. */
function addCompleted(
	sessions: Map<number, StoredSession>,
	attempts: Iterable<StoredSessionAttempt>,
) {
	for (const { attempt, session } of attempts) {
		if (typeof session !== 'undefined') sessions.set(attempt, session);
	}
	return sessions;
}

/**
 * Another invocation deleted the generation that this one uses between two waves, such as with
 * `--force`. The waves of this invocation would then mix two generations.
 */
export class ReplacedGenerationError extends AscendoError {
	override readonly name = 'ReplacedGenerationError';
	readonly case: string;
	readonly condition: Condition;

	constructor({ case: id, condition }: ChainGeneration) {
		super(`Another invocation replaced the sessions of ${id} (${condition}). Run again.`);
		this.case = id;
		this.condition = condition;
	}
}

/**
 * A generation of the plugin condition needs the first wave to be reused, so that a reused case
 * carries at most the reuse bias of the first wave. A baseline session loads no plugin and observes
 * nothing. It therefore needs none.
 */
export function minimumAttemptsOf(condition: Condition) {
	switch (condition) {
		case 'baseline':
			return 0;
		case 'plugin':
			return FIRST_WAVE;
	}
}

/** Where the session of an attempt runs: its generation, its start, and its home. */
interface AttemptSession {
	readonly generation: Generation;
	readonly start: Start;
	readonly paths: SessionPaths;
}

async function runAttemptSession(
	invocation: Invocation,
	{ case: evalCase, condition, attempt }: AttemptJob<Case>,
	{ generation, start, paths }: AttemptSession,
) {
	const directory = invocation.store.attemptDirectory(generation, attempt);
	const raw = invocation.store.rawLogOf(directory);
	return await replaceDirectory(invocation.store.staging, directory, async staging => {
		await using launched = await launch(invocation, {
			condition,
			start,
			kind: 'agent',
			prompt: evalCase.prompt,
			overrides: evalCase.overrides,
			raw,
			paths,
			plugins: evalCase.plugins,
		});
		return await storeSession(
			{ staging, spell: invocation.sandbox.sessions.spell, digests: invocation.digests },
			launched,
		);
	});
}

interface SessionTarget {
	readonly staging: string;
	readonly spell: Spell;
	/** The current digest of each observation, which the stored observations carry. */
	readonly digests: ReadonlyMap<string, string>;
}

async function storeSession(
	{ staging, spell, digests }: SessionTarget,
	{
		home,
		cwd,
		state,
		worlds,
		versions,
		plugins,
		agent: { outcome, session, changes, calls },
	}: Launched,
) {
	const observed = observeSession(plugins, outcome.observed);
	const locations = locationsOf({ cwd, home, state }, plugins, spell);
	const stored = {
		versions,
		session,
		triggers: triggersOf(outcome.invoked),
		changes,
		observed: digestObserved(observed, digests),
		pessimized: scrubbedCauses(observed.pessimized, locations),
	} satisfies StoredSession;
	return await writeSession(staging, {
		messages: outcome.messages,
		workspace: cwd,
		worlds,
		stored,
		locations,
		trace: {
			skills: skillsOf(outcome.invoked),
			// Graders read the calls as JSON, the same as in a later invocation that reuses them.
			calls: Calls.parse(calls),
			servers: worlds.map(({ id }) => id),
		},
	});
}

/**
 * Each judge and each `.ts` grader with `cache` keeps its own cache entry, so that editing one
 * grader or one rubric grades with no other one again.
 */
async function gradeAttempt(graded: Graded, changes: StoredSession['changes']) {
	const { invocation, job, generation, key } = graded;
	await using evidence = new SharedEvidence(
		invocation.store.evidence(generation, job.attempt),
		sessionPathsOf(join(invocation.judges, `${nameOf(key)}-${job.attempt}`), 'run'),
	);

	const [checking, judging] = await Promise.allSettled([
		checkAttempt(graded, changes),
		settleAll(job.case.judges.map(async judge => await judgeAttempt(graded, judge, evidence))),
	]);
	const checked = settledValue(checking);
	const judged = settledValue(judging);

	const judgeVersions = new Set<string>();
	for (const { version } of judged) judgeVersions.add(version);

	return {
		graders: [...checked, ...judged.map(({ outcome }) => outcome)],
		judgeSessions: judged.flatMap(({ sessions }) => sessions),
		judgeVersions: sortVersions(judgeVersions),
	};
}

/** The databases close when the `.ts` graders settle. This happens before any vote waits for a slot. */
async function checkAttempt(graded: Graded, changes: StoredSession['changes']) {
	await using context = new SharedContext(graded, changes);
	return await settleAll(
		graded.job.case.graders.map(async named => {
			const score = await checkOnce(graded, named, context);
			return checkOutcome(named, score);
		}),
	);
}

/** Only a grader with `cache` reads or writes the store. */
async function checkOnce(graded: Graded, named: NamedGrader, context: SharedContext) {
	if (!named.grader.cache) {
		return { value: await checkGrader(named, await context.get(), graded.run), cached: false };
	}

	const entry = await gradeEntry(graded, named);
	return await readOrFill(
		graded,
		entry,
		async () => await checkGrader(named, await context.get(), graded.run),
	);
}

/** What every `.ts` grader of an attempt reads. The first one that runs opens it. */
class SharedContext implements AsyncDisposable {
	readonly #graded: Graded;
	readonly #changes: StoredSession['changes'];
	readonly #databases = new AsyncDisposableStack();
	#opening: Promise<GradeContext> | undefined;

	constructor(graded: Graded, changes: StoredSession['changes']) {
		this.#graded = graded;
		this.#changes = changes;
	}

	async get() {
		this.#opening ??= openContext(this.#graded, this.#changes, this.#databases);
		return await this.#opening;
	}

	async [Symbol.asyncDispose]() {
		await this.#databases.disposeAsync();
	}
}

async function gradeEntry(
	{ invocation: { store, checkDigests, servers }, job, generation, key }: Graded,
	{ id }: NamedGrader,
) {
	const file = join(job.case.directory, '+graders', id);
	const gradeKey = digestValue({
		session: key,
		grader: id,
		files: await checkDigests.get(file),
		// The transcript lists the tools of every server. The session key leaves out the servers outside the set.
		tools: servers
			.values()
			.map(({ server }) => [server.id, server.tools.map(({ name }) => name)] as const)
			.toArray(),
	});
	return store.grade(generation, job.attempt, gradeKey);
}

async function openContext(
	{ invocation: { store, database, servers: suite }, job, generation }: Graded,
	changes: StoredSession['changes'],
	disposables: AsyncDisposableStack,
) {
	const [messages, { servers, calls, skills }] = await Promise.all([
		store.readMessages(generation, job.attempt),
		store.readTrace(generation, job.attempt),
	]);
	const snapshots = await store.readDatabases(generation, job.attempt, servers);

	const databases = snapshots.map(([id, snapshot]) => {
		const digested = suite.get(id);
		if (typeof digested === 'undefined') {
			throw new TypeError(`The trace names unknown server ${id}.`);
		}

		const { client, handle } = disposables.use(
			restoreDatabase(snapshot, digested.server, database),
		);
		// A write would change what the next grader sees.
		client.exec('PRAGMA query_only = ON');
		return [id, handle] as const;
	});

	const { workspace } = store.evidence(generation, job.attempt);
	return {
		transcript: createTranscript({
			messages,
			calls: suiteCalls(
				suite.values().map(({ server }) => server),
				calls,
			),
			skills,
		}),
		workspace: { root: workspace, changes },
		db: Object.fromEntries(databases),
	} satisfies GradeContext;
}

async function judgeAttempt(graded: Graded, judge: Judge, evidence: SharedEvidence) {
	const { invocation, job, generation, key } = graded;
	const { store, settings } = invocation;
	const { overrides, votes } = resolveJudge(settings.judge.harness, judge);

	const judgementKey = digestValue({
		session: key,
		judge: judge.id,
		instructions: SYSTEM_PROMPT,
		rubric: judge.rubric,
		harness: settings.judge,
		overrides,
		votes,
	});
	const entry = store.judgement(generation, job.attempt, judgementKey);

	const judgement = await readOrFill(graded, entry, async () => {
		const { scheduler, versions, sandbox, signal } = invocation;
		const { verdicts, sessions } = await castJudge(
			judge.id,
			{
				rubric: judge.rubric,
				overrides,
				votes,
				logs: store.logsOf(entry.directory),
			},
			graded.run,
			{
				slot: async vote => await scheduler.run(job.votePriority, vote),
				evidence,
				sandbox,
				signal,
			},
		);
		return { version: versions.judge, verdicts, sessions };
	});

	return {
		outcome: judgeOutcome(judge, judgement),
		sessions: judgement.value.sessions,
		version: judgement.value.version,
	};
}

/** A fresh session has no stored step, so that every step fills its entry. */
async function readOrFill<Value extends JsonValue>(
	{ fresh, invocation }: Pick<Graded, 'fresh' | 'invocation'>,
	{ directory, file, schema }: Entry<Value>,
	fill: () => Promise<Value>,
) {
	const cached = await readUnless(
		fresh,
		async () => await readJson(join(directory, file), schema),
	);
	if (typeof cached !== 'undefined') return { value: cached, cached: true };

	const value = await replaceDirectory(invocation.store.staging, directory, async staging => {
		const filled = await fill();
		await writeJson(join(staging, file), filled);
		return filled;
	});
	return { value, cached: false };
}
