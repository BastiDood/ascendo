import { join, relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import { once, settleAll, settledValue } from '@ascendo/adapter/settle';
import { type GradeContext, AscendoError } from '@ascendo/core';
import type { Spell } from '@ascendo/core/harness';
import type { RunRecord, InterruptedRun } from '@ascendo/reporter';
import type { JsonValue } from 'type-fest';

import { caseChainKey, sessionKey, startAfter, worldStart, type Start } from './chain.ts';
import type { Condition } from './condition.ts';
import { turnKey, type Judge, type Case, type NamedGrader, type Turn } from './discover/index.ts';
import { readEvidence, writeEvidence } from './evidence.ts';
import { readJson, readUnless, replaceDirectory, writeJson } from './files.ts';
import {
	checkGeneration,
	chooseGeneration,
	digestObserved,
	minimumAttemptsOf,
	unionOf,
	type Generation,
	type ObservedDigests,
} from './generation.ts';
import {
	castJudge,
	databaseEvidence,
	checkGrader,
	checkOutcome,
	judgeOutcome,
	prepareEvidence,
	type GradedRun,
} from './grade/index.ts';
import { locationsOf, scrubbedCauses } from './history/index.ts';
import { attemptPaths, nameOf, sessionPathsOf, type SessionPaths } from './homes.ts';
import type { Invocation } from './invocation.ts';
import { namedTriggers, triggersOf } from './invoked.ts';
import { launch, type Launched } from './launch.ts';
import { lockChain } from './lock/index.ts';
import { observeSession, type Disclosure, type Pessimization } from './observe/index.ts';
import type { Chain, TurnJob } from './plan/index.ts';
import { turnWarningsOf, type FinishedRun } from './report.ts';
import { scheduleAttempts, type Attempts } from './schedule.ts';
import { scoreRun } from './score/index.ts';
import { statusOf } from './session.ts';
import { readDatabase } from './snapshot.ts';
import { isStale, sortVersions, type RunVersions } from './stale.ts';
import {
	writeSession,
	type ChainGeneration,
	type Entry,
	type StoredSession,
	type StoredSessionAttempt,
} from './store.ts';
import { createTrace, suiteCalls } from './trace.ts';

/** What one attempt shares between its grading steps. */
interface Graded {
	readonly invocation: Invocation;
	readonly job: Chain<Case>;
	readonly generation: Generation;
	/** The session key of the generation. */
	readonly key: string;
	readonly run: GradedRun;
	/** The session ran now, so that its directory holds no grade yet. */
	readonly fresh: boolean;
	readonly world: Start['world'];
	readonly ddl: StoredSession['ddl'];
	readonly snapshots: { readonly get: (id: string) => Promise<Buffer> };
}

interface ChainWave {
	readonly attempts: Attempts;
	readonly failure: AbortController;
	readonly onFinished: (run: RunRecord) => void;
}

/** Resolve the Recording before locking. Keep the Chain locked through every Session and grade of this Wave. */
export async function runChain(
	invocation: Invocation,
	job: Chain<Case>,
	{ attempts, failure, onFinished }: ChainWave,
) {
	const { generations, store, signal, scheduler, runs } = invocation;
	using guard = new DisposableStack();

	let start: Start;
	let selected: ChainGeneration;
	try {
		const { start: origin, chain } = await chainOf(invocation, job);
		start = origin;
		guard.use(await lockChain(store.sessionChain(chain), signal));
		selected = await generationOf(invocation, chain, job, generations.get(job));
		generations.set(job, selected);
	} catch (error) {
		return Array.from({ length: attempts.last - attempts.first + 1 }, (_, index) => {
			const run = interrupt(attempts.first + index, error);
			onFinished(run);
			return run;
		});
	}

	const { generation, sessions } = selected;
	const key = sessionKey(generation);
	return await scheduleAttempts<StoredSession, RunRecord>(attempts, runs, {
		cached: sessions,
		async run(attempt) {
			return await scheduler.run(job.priority, signal, async () => {
				const paths = attemptPaths(invocation.agents, key, { attempt, runs });
				return await runAttemptSession(invocation, job, {
					attempt,
					generation,
					start,
					paths,
				});
			});
		},
		async grade(attempt, stored) {
			const snapshots = new Map<string, Promise<Buffer>>();

			return await finishAttempt(
				{
					invocation,
					job,
					generation,
					key,
					run: { case: job.case.id, condition: job.condition, attempt },
					fresh: !sessions.has(attempt),
					world: start.world,
					ddl: stored.ddl,
					snapshots: { get: async id => await snapshots.getOrInsertComputed(id, load) },
				},
				stored,
			);

			async function load(id: string) {
				return await readDatabase(store.attemptDirectory(generation, attempt), id);
			}
		},
		interrupt,
		onFinished,
	});
	function interrupt(attempt: number, error: unknown) {
		if (!signal.aborted) failure.abort(error);

		return {
			case: job.case.id,
			condition: job.condition,
			attempt,
			status: 'interrupted',
		} satisfies InterruptedRun;
	}
}

async function finishAttempt(
	graded: Graded,
	{ session, versions: ran, triggers, changes, observed, pessimized, disclosed }: StoredSession,
) {
	const { invocation, job, generation } = graded;
	const { store } = invocation;
	const { case: evalCase, condition } = job;
	const { attempt } = graded.run;

	const { graders, judgeSessions, judgeVersions } =
		evalCase.judges.length > 0 && graded.world.length > 0
			? await invocation.databaseGrades.run(job.votePriority, invocation.signal, grade)
			: await grade();

	async function grade() {
		return await gradeAttempt(graded, changes);
	}

	const { score, passed } = scoreRun(graders);
	const status = statusOf(session.errors);
	const versions = { run: ran, judge: judgeVersions } satisfies RunVersions;
	const seen = await seenWithTurns(invocation, { observed, pessimized, disclosed }, job.turn);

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
		triggers: namedTriggers(
			triggers,
			evalCase.triggers,
			invocation.settings.run.harness,
			invocation.plugins,
		),
		graders,
		changes,
		session,
		...seen,
		judgeSessions,
		directory: toPosix(relative(invocation.root, store.attemptDirectory(generation, attempt))),
	} satisfies FinishedRun;
}

/** What a session observed of its plugins. */
interface Seen {
	readonly observed: ObservedDigests;
	readonly pessimized: readonly Pessimization[];
	readonly disclosed: readonly Disclosure[];
}

/**
 * What the session observed, together with what the recordings of the turns that it continues
 * observed. These turns put their reads into the context of the session, so that a pin depends on
 * them too. Each warning of a turn names the turn. Its call is not in the transcript of the run.
 */
async function seenWithTurns(
	{ recordings }: Invocation,
	{ observed, pessimized, disclosed }: Seen,
	turn?: TurnJob<Turn>,
) {
	const jobs: TurnJob<Turn>[] = [];
	for (let job = turn; typeof job !== 'undefined'; job = job.parent) jobs.push(job);

	const recorded = await Promise.all(
		jobs.map(async job => ({ turn: turnKey(job.turn), recording: await recordings.get(job) })),
	);
	return {
		observed: unionOf([observed, ...recorded.map(({ recording }) => recording.observed)]),
		pessimized: turnWarningsOf(
			pessimized,
			recorded.map(({ turn, recording }) => ({
				turn,
				warnings: recording.pessimized,
			})),
		),
		disclosed: turnWarningsOf(
			disclosed,
			recorded.map(({ turn, recording }) => ({
				turn,
				warnings: recording.disclosed,
			})),
		),
	};
}

/** The start that the sessions of a chain share and the chain key. */
async function chainOf(invocation: Invocation, { case: evalCase, condition, turn }: Chain<Case>) {
	const start =
		typeof turn === 'undefined'
			? worldStart(invocation.starts, evalCase, evalCase.world)
			: startAfter(turn, await invocation.recordings.get(turn));
	return { start, chain: caseChainKey(invocation, { case: evalCase, condition }, start) };
}

/**
 * The generation that every attempt of a chain uses in this invocation. It holds the completed
 * sessions of the generation. The first grant of the lock of the chain chooses it. `--refresh` deletes
 * every stored generation first. Each later grant reads the other attempts of the same generation.
 * Another invocation can have completed more of them in between. A completed session that the
 * invocation knows stays as it is.
 */
async function generationOf(
	{ store, refreshConditions, digests }: Invocation,
	chain: string,
	{ case: { id }, condition }: Pick<Chain<Case>, 'case' | 'condition'>,
	last: ChainGeneration | undefined,
) {
	if (typeof last !== 'undefined') {
		const mark = await store.readMark(last.generation);
		if (mark !== last.mark) throw new ReplacedGenerationError(last);

		const attempts = await store.attemptsOf(last.generation, last.sessions);
		// Another Invocation can extend the same Generation with different handler or Plugin sources.
		const { readable, changed } = checkGeneration(last.generation.number, attempts, digests);
		if (!readable || changed.length > 0) throw new ReplacedGenerationError(last);

		const sessions = addCompleted(new Map(last.sessions), attempts);
		return { ...last, sessions } satisfies ChainGeneration;
	}

	const force = refreshConditions.has(condition);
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
 * Another Invocation replaced the Generation or added incompatible Attempts between Waves.
 */
export class ReplacedGenerationError extends AscendoError {
	override readonly name = 'ReplacedGenerationError';
	readonly case: string;
	readonly condition: Condition;

	constructor({ case: id, condition }: ChainGeneration) {
		super(
			`Another invocation changed the stored sessions of \`${id}\` (\`${condition}\`). Run again.`,
		);
		this.case = id;
		this.condition = condition;
	}
}

/** Where the session of an attempt runs: its generation, its start, and its home. */
interface AttemptSession {
	readonly attempt: number;
	readonly generation: Generation;
	readonly start: Start;
	readonly paths: SessionPaths;
}

async function runAttemptSession(
	invocation: Invocation,
	{ case: evalCase, condition }: Chain<Case>,
	{ generation, start, paths, attempt }: AttemptSession,
) {
	const directory = invocation.store.attemptDirectory(generation, attempt);
	const raw = invocation.store.rawLogOf(directory);
	return await replaceDirectory(invocation.store.staging, directory, async staging => {
		await using resources = new AsyncDisposableStack();
		const launched = await launch(invocation, resources, {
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
			{
				staging,
				invocation: invocation.directory,
				spell: invocation.sandbox.sessions.spell,
				digests: invocation.digests,
			},
			launched,
		);
	});
}

interface SessionTarget {
	readonly staging: string;
	/** The temporary directory of the invocation. */
	readonly invocation: string;
	readonly spell: Spell;
	/** The current digest of each observation, which the stored observations carry. */
	readonly digests: ReadonlyMap<string, string>;
}

async function storeSession(
	{ staging, invocation, spell, digests }: SessionTarget,
	{ home, cwd, state, worlds, ddl, versions, plugins, agent }: Launched,
) {
	const { outcome, session, changes, handlers } = agent;
	const observed = observeSession(plugins, outcome.observed);
	const locations = locationsOf({ invocation, cwd, home, state }, plugins, spell);
	const stored = {
		ddl,
		versions,
		session,
		triggers: triggersOf(outcome.invoked),
		changes,
		observed: digestObserved(observed, handlers, digests),
		...scrubbedCauses(observed, locations),
	} satisfies StoredSession;
	const [sessionWrite, evidenceWrite] = await Promise.allSettled([
		writeSession(staging, {
			messages: outcome.messages,
			workspace: cwd,
			worlds,
			stored,
			locations,
		}),
		writeEvidence(staging, agent, locations),
	]);
	settledValue(evidenceWrite);
	return settledValue(sessionWrite);
}

/**
 * Each judge and each `.ts` grader with `cache` keeps its own cache entry, so that editing one
 * grader or one rubric grades with no other one again.
 */
async function gradeAttempt(graded: Graded, changes: StoredSession['changes']) {
	const {
		job,
		invocation,
		generation,
		key,
		run: { attempt },
	} = graded;
	const session = once(async () => await readSession(graded));
	const inputs = job.case.judges.length === 0 ? null : await prepare();
	const [judging, checking] = await Promise.allSettled([
		judgeAll(),
		checkAttempt(graded, session, changes),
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

	async function prepare() {
		const { trace, transcripts } = await session();
		const { sandbox } = invocation;
		const databases = await databaseEvidence({
			ddl: graded.ddl,
			world: graded.world,
			snapshots: graded.snapshots,
			credentials: [sandbox.sessions.credential, sandbox.judges.credential],
		});

		return {
			...invocation.store.evidence(generation, attempt),
			target: sessionPathsOf(join(invocation.judges, `${nameOf(key)}-${attempt}`), '+run'),
			session: key,
			databases,
			trace,
			transcripts: await transcripts(),
		};
	}

	async function judgeAll() {
		if (inputs === null) return [];

		await using directories = new AsyncDisposableStack();
		const evidence = prepareEvidence(directories, inputs);
		return await settleAll(
			job.case.judges.map(async judge => await judgeAttempt(graded, evidence, judge)),
		);
	}
}

/** Only a code Grader that runs needs databases. Close them when all checks settle. */
async function checkAttempt(
	graded: Graded,
	session: () => ReturnType<typeof readSession>,
	changes: StoredSession['changes'],
) {
	await using databases = new AsyncDisposableStack();
	const context = once(
		async () => await openContext(graded, databases, await session(), changes),
	);
	return await settleAll(
		graded.job.case.graders.map(async named => {
			const score = named.grader.cache
				? await readOrFill(graded, await gradeEntry(graded, named), check)
				: { value: await check(), cached: false };
			return checkOutcome(named, score);

			async function check() {
				return await checkGrader(graded.run, await context(), named);
			}
		}),
	);
}

async function gradeEntry(
	{ invocation: { store, codeDigests }, job, generation, key, run: { attempt } }: Graded,
	{ id }: NamedGrader,
) {
	const { keys } = await codeDigests.checks.get(job.case).get(id);
	return store.grade(generation, attempt, keys.get(key));
}

async function openContext(
	{
		invocation: { store, servers: suite },
		snapshots: images,
		generation,
		run: { attempt },
	}: Graded,
	disposables: AsyncDisposableStack,
	{ native, trace, servers }: Awaited<ReturnType<typeof readSession>>,
	changes: StoredSession['changes'],
) {
	const snapshots = await Promise.all(
		servers.map(async id => [id, await images.get(id)] as const),
	);
	const databases = snapshots.map(([id, snapshot]) => {
		const digested = suite.get(id);
		if (typeof digested === 'undefined') {
			throw new TypeError(`The trace names unknown server \`${id}\`.`);
		}

		const { handle } = digested.server.database.open(disposables, snapshot, 'read-only');
		return [id, handle] as const;
	});

	const { workspace } = store.evidence(generation, attempt);
	return {
		runtime: native.runtime,
		native,
		trace,
		workspace: { root: workspace, changes },
		db: Object.fromEntries(databases),
	} satisfies GradeContext;
}

async function readSession({
	invocation: { store, servers: suite, sandbox, scheduler },
	run: { attempt },
	generation,
}: Graded) {
	const [messages, { open, calls, skills, tools, dispatches, transcripts }] = await Promise.all([
		store.readMessages(generation, attempt),
		readEvidence(scheduler.sources, store.attemptDirectory(generation, attempt)),
	]);
	const { native, activity } = await sandbox.sessions.evidence(open, tools);
	return {
		native,
		servers: Object.keys(calls),
		transcripts,
		trace: createTrace({
			activity,
			main: native.main,
			dispatches,
			messages,
			calls: suiteCalls(
				suite.values().map(({ server }) => server),
				calls,
			),
			skills,
		}),
	};
}

async function judgeAttempt(
	graded: Graded,
	evidence: ReturnType<typeof prepareEvidence>,
	judge: Judge,
) {
	const {
		invocation,
		job,
		generation,
		run: { attempt },
	} = graded;
	const { store, judgeDigests } = invocation;
	const { ballot, keys } = judgeDigests.get(judge);
	const entry = store.judgement(generation, attempt, keys.get(evidence.key));

	const judgement = await readOrFill(graded, entry, async () => {
		const { scheduler, versions, sandbox, signal } = invocation;
		const { verdicts, sessions } = await castJudge(
			graded.run,
			{
				voteOrder: job.voteOrder,
				slot: async vote => await scheduler.run(job.votePriority, signal, vote),
				paths: evidence.paths,
				schemaPrompt: evidence.schemaPrompt,
				sandbox,
				signal,
			},
			judge.id,
			{ ...ballot, logs: store.logsOf(entry.directory) },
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
