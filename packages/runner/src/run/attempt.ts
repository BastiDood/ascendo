import { relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import { settledValue } from '@ascendo/adapter/settle';
import { AscendoError } from '@ascendo/core';
import type { RunRecord, InterruptedRun } from '@ascendo/reporter';

import { caseChainKey, sessionKey, startAfter, worldStart, type Start } from './chain.ts';
import type { Condition } from './condition.ts';
import { turnKey, type Case, type Turn } from './discover/index.ts';
import { writeEvidence } from './evidence.ts';
import { replaceDirectory } from './files.ts';
import {
	checkGeneration,
	chooseGeneration,
	digestObserved,
	minimumAttemptsOf,
	unionOf,
	type Generation,
	type ObservedDigests,
} from './generation.ts';
import { caseGrades, type GradedRun } from './grade/index.ts';
import { gradeSession } from './grading.ts';
import { locationsOf, replaceLocations, scrubbedCauses } from './history/index.ts';
import { attemptPaths, type SessionPaths } from './homes.ts';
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
import { isStale, type RunVersions } from './stale.ts';
import {
	writeSession,
	type ChainGeneration,
	type StoredSession,
	type StoredSessionAttempt,
} from './store.ts';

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
		const resolved = await chainOf(invocation, job);
		if (resolved === null) return null;

		const { start: origin, chain } = resolved;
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
		async run(attempt, remaining) {
			return await scheduler.run(remaining + job.judgeSteps, signal, async () => {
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
				},
				stored,
			);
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

	const {
		graders: results,
		errors,
		judgeSessions,
		judgeVersions,
	} = await gradeSession(
		{
			...graded,
			job: {
				subject: job.case,
				gradePriority: job.judgeSteps,
				voteOrder: job.voteOrder,
			},
			directory: store.attemptDirectory(generation, attempt),
		},
		changes,
	);

	const [error, ...others] = errors;
	if (typeof error !== 'undefined') {
		throw others.length === 0
			? error
			: new AggregateError(errors, `${errors.length} Graders of one Run failed.`);
	}

	const graders = caseGrades(evalCase, results);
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
		jobs.map(async job => {
			const result = await recordings.get(job);
			if (result.status === 'invalid') {
				throw new TypeError('An Attempt resumed an invalid Recording.');
			}
			return { turn: turnKey(job.turn), recording: result.recording };
		}),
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
	let start: Start;
	if (typeof turn === 'undefined') {
		start = worldStart(invocation.starts, evalCase, evalCase.world);
	} else {
		const result = await invocation.recordings.get(turn);
		if (result.status === 'invalid') return null;
		start = startAfter(turn, result.recording);
	}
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
				invocation,
				logs: invocation.store.logsOf(directory),
			},
			launched,
		);
	});
}

interface SessionTarget {
	readonly staging: string;
	readonly invocation: Invocation;
	/** The directory of the raw logs of the attempt. */
	readonly logs: string;
}

async function storeSession(
	{ staging, logs, invocation: { directory, machine, restore, digests, sandbox } }: SessionTarget,
	{ home, cwd, state, worlds, ddl, versions, plugins, agent }: Launched,
) {
	const { spell, normalize } = sandbox.sessions;
	const { outcome, session, changes, handlers } = agent;
	const observed = observeSession(plugins, outcome.observed);
	const locations = locationsOf({ invocation: directory, cwd, home, state }, plugins, spell);
	const stored = {
		ddl,
		versions,
		session,
		triggers: triggersOf(outcome.invoked),
		changes,
		observed: digestObserved(observed, handlers, digests),
		...scrubbedCauses(observed, scrub),
	} satisfies StoredSession;
	const [sessionWrite, evidenceWrite] = await Promise.allSettled([
		writeSession(
			staging,
			{ messages: outcome.messages, workspace: cwd, worlds, stored, scrub },
			restore,
		),
		writeEvidence(staging, { ...agent, logs }, { normalize, scrub }),
	]);
	settledValue(evidenceWrite);
	return settledValue(sessionWrite);

	function scrub(text: string) {
		return replaceLocations(text, locations, { ...machine, spell });
	}
}
