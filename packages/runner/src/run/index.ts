import { homedir } from 'node:os';
import { basename, join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { settleAll } from '@ascendo/adapter/settle';
import type { Harness, RateLimit } from '@ascendo/core/harness';
import type { RunRecord } from '@ascendo/reporter';

import { writeReport } from '#report.ts';

import { runChain } from './attempt.ts';
import { CONDITIONS } from './condition.ts';
import type { EvaluationOptions, HarnessReport, InvocationEvent } from './contract.ts';
import { createTemplate } from './database.ts';
import type { Case, Turn } from './discover/index.ts';
import { observationDigests } from './generation.ts';
import { codeDigests, graderSources, judgeDigests } from './grade/index.ts';
import { restoreMachine } from './history/index.ts';
import type { Invocation, ObservedCopy } from './invocation.ts';
import { Ledger } from './ledger.ts';
import { maxRunsOf, type Mode } from './mode.ts';
import { preparePins, type PreparePin } from './pin/prepare/index.ts';
import {
	planChains,
	planRecordings,
	type TurnJob,
	planKey,
	type Chain,
	type PlannedTurn,
} from './plan/index.ts';
import { checkStart } from './preflight.ts';
import { harnessCopies, prepareSuite } from './prepare.ts';
import { recordTurn, type RecordingAssertion } from './recording/index.ts';
import { createReportId } from './report-id.ts';
import { buildReport, recordingRoots, summarizeAssertions } from './report.ts';
import { ROLES, type Role } from './role.ts';
import { Scheduler, type Attempts } from './schedule.ts';
import {
	plannedRuns,
	sizedCasesOf,
	waveStopOf,
	type SizedCase,
	type WaveStop,
} from './score/index.ts';
import { selectCases } from './select.ts';
import { harnessesOf, judgeOf, resolveSettings } from './settings.ts';
import { copyStarts } from './starts.ts';
import { RateLimitedError, stopOf } from './stop.ts';
import { Store, type ChainGeneration } from './store.ts';
import { TemporaryDirectory } from './temporary.ts';
import { FIRST_WAVE } from './wave.ts';

/** What every harness of the invocation shares: the suite, the scheduler, and the stop for a failure. */
interface SharedRun extends Pick<
	Invocation,
	'root' | 'refreshConditions' | 'servers' | 'templates' | 'listings' | 'starts' | 'codeDigests'
> {
	readonly mode: Mode;
	/** The copy of every plugin of the plugin source under the scope of each harness by plugin name and then by harness ID. */
	readonly plugins: ReadonlyMap<string, ReadonlyMap<string, ObservedCopy>>;
	readonly env: EvaluationOptions['env'];
	readonly signal: AbortSignal;
	/** A failure in user code or in Ascendo stops every harness; a rate limit stops only its own. */
	readonly failure: AbortController;
	/** The one directory of the invocation, which holds a directory for each harness. */
	readonly directory: string;
	/** One report ID for the reports of every harness, each of which may be pinned independently. */
	readonly id: string;
	readonly suite: string;
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly concurrency: number;
	readonly votes: number;
	readonly preflight: boolean;
	/** The most runs of each case in each condition that the waves of a role plan, which the mode caps. */
	readonly maxRuns: number;
	readonly scheduler: Scheduler;
	readonly databaseGrades: Scheduler;
	readonly preparePin: PreparePin;
}

export type EvaluationResult = Awaited<ReturnType<typeof evaluate>>;

/**
 * Runs the suite on each harness of `+config.ts` that runs a selected case, side by side on one
 * scheduler. Each has its own store, ledger, stop, report, and pin. Returns the report of each.
 */
export async function evaluate(
	{ startedAt, root, suite, source, mode, globs, env, refresh, signal }: EvaluationOptions,
	onEvent?: (event: InvocationEvent) => void,
) {
	await using temporary = await TemporaryDirectory.create(root);
	const { path: directory } = temporary;
	const {
		config,
		servers,
		cases: discovered,
		listings,
		modules,
		plugins,
		loaded,
	} = await prepareSuite({ root, suite, source }, directory);
	const cases = selectCases(discovered, globs);
	const starts = await copyStarts(modules, cases, join(directory, '+workspaces'));

	const shared: SharedRun = {
		root,
		mode,
		env,
		refreshConditions: new Set(
			CONDITIONS.values().filter(condition => refresh === 'all' || refresh === condition),
		),
		signal,
		failure: new AbortController(),
		directory,
		id: createReportId(),
		suite: basename(suite),
		globs,
		startedAt,
		concurrency: config.concurrency,
		votes: config.judge.votes,
		preflight: config.stopOnRecordingFailure,
		maxRuns: maxRunsOf(mode, config.maxRuns),
		scheduler: new Scheduler(config.concurrency),
		databaseGrades: new Scheduler(config.concurrency),
		plugins,
		servers,
		templates: new Memo(async server => await createTemplate(server, config.database)),
		listings,
		starts,
		codeDigests: codeDigests(servers, graderSources(modules)),
		preparePin: preparePins({ root, suite, modules, plugins: loaded.plugins }),
	};

	// Every harness reads its pin before any session runs, so that a broken pin costs nothing.
	const started = await settleAll(
		harnessesOf(config).reduce<Promise<StartedHarness>[]>((starts, harness) => {
			const own = cases.filter(({ harness: set }) => set.has(harness.id));
			if (own.length > 0) starts.push(startHarness(shared, harness, own));
			return starts;
		}, []),
	);
	for (const {
		pinContext: { conflict },
	} of started) {
		if (typeof conflict !== 'undefined') onEvent?.({ type: 'conflict', conflict });
	}

	if (shared.preflight) {
		await settleAll(
			started.flatMap(({ harness, invocation, plan }) =>
				plan.starts
					.values()
					.map(
						async job =>
							await checkStart(invocation.recordings.get(job), {
								harness,
								signal: invocation.signal,
								failure: shared.failure,
							}),
					)
					.toArray(),
			),
		);
	}

	let total = 0;
	let finished = 0;
	return await settleAll(
		started.map(
			async each =>
				await runHarness(shared, each, {
					onPlanned(count) {
						total += count;
					},
					onFinished(run) {
						onEvent?.({
							type: 'finished',
							run,
							progress: { finished: ++finished, total, harness: each.harness },
						});
					},
				}),
		),
	);
}

type StartedHarness = Awaited<ReturnType<typeof startHarness>>;

/**
 * Starts one harness, plans its chains, and reads its pin, so that its runs only wait for slots.
 */
async function startHarness(
	{
		root,
		env,
		refreshConditions,
		signal,
		failure,
		directory,
		concurrency,
		votes,
		preflight,
		scheduler,
		databaseGrades,
		plugins: copies,
		servers,
		templates,
		listings,
		starts,
		codeDigests,
		preparePin,
	}: SharedRun,
	harness: Harness,
	cases: readonly Case[],
) {
	const judgeHarness = judgeOf(harness);
	const [run, judge] = await Promise.all([harness.version(), judgeHarness.version()]);
	const stop = new AbortController();
	const halt = AbortSignal.any([signal, failure.signal, stop.signal]);
	const host = {
		env,
		onRateLimit(limit: RateLimit) {
			stop.abort(new RateLimitedError(limit));
		},
	};
	const sessions = harness.start(host);
	const judges = judgeHarness === harness ? sessions : judgeHarness.start(host);
	const plugins = harnessCopies(copies, harness.id);
	const homes = join(directory, harness.id);
	const machine = { host: homedir(), project: root };
	const store = new Store(root, harness.id, restore);

	const settings = resolveSettings(harness, { concurrency, votes });

	// The memo of Recordings calls back into the invocation that holds them.
	const checked = new Map<TurnJob<Turn>, RecordingAssertion>();
	const invocation: Invocation = {
		root,
		machine,
		restore,
		directory,
		settings,
		runtime: harness.runtime,
		plugins,
		digests: observationDigests(plugins.values(), servers.values()),
		servers,
		refreshConditions,
		sandbox: { sessions, judges, ledger: new Ledger() },
		store,
		scheduler,
		databaseGrades,
		runs: harness.scheduling?.runs ?? 'sequential',
		agents: join(homes, '+agents'),
		judges: join(homes, '+judges'),
		recordingCopies: join(homes, '+recordings'),
		signal: halt,
		versions: { run, judge },
		templates,
		listings,
		starts,
		codeDigests,
		judgeDigests: judgeDigests(settings.judge),
		generations: new Map<Chain<Case>, ChainGeneration>(),
		voteOrder: judgeHarness.scheduling?.votes ?? 'first-then-parallel',
		recordings: new Memo(async job => {
			const result = await recordTurn(invocation, job);
			if (result.status === 'invalid' && result.origin !== job) return result;
			if (result.assertion !== null) checked.set(job, result.assertion);
			return result;
		}),
	};
	function restore(text: string) {
		return restoreMachine(text, { ...machine, spell: sessions.spell });
	}

	const chains = planChains({
		cases,
		conditions: CONDITIONS,
		runs: invocation.runs,
		preflight,
		voteOrder: invocation.voteOrder,
	});
	return {
		harness: harness.id,
		invocation,
		stop,
		cases,
		chains,
		checked,
		plan: planRecordings(chains),
		pinContext: await preparePin(invocation, cases),
	};
}

/** A role with the reason that its waves stopped. */
type RoleWaves = readonly [role: Role, waves: WaveStop];

/** What a harness reports while its waves run. */
interface HarnessProgress {
	readonly onPlanned: (count: number) => void;
	readonly onFinished: (run: RunRecord) => void;
}

/** The roles of a harness run their waves side by side on the shared scheduler. */
async function runHarness(
	{ root, id, suite, globs, startedAt, mode, signal, failure, maxRuns }: SharedRun,
	{ harness, invocation, stop, cases, chains, checked, plan, pinContext }: StartedHarness,
	progress: HarnessProgress,
) {
	const roots = recordingRoots(cases);

	const roles = await settleAll(
		ROLES.reduce<Promise<WaveResult>[]>((running, role) => {
			const own = chains.filter(({ case: { role: caseRole } }) => caseRole === role);
			if (own.length > 0 && !invocation.signal.aborted) {
				running.push(
					runWaves(
						{ invocation, failure, maxRuns, chains: own, roots, ...progress },
						role,
					),
				);
			}
			return running;
		}, []),
	);
	const runs = roles.flatMap(({ records }) => records);
	const waves = new Map(
		roles.reduce<RoleWaves[]>((stops, { role, waves }) => {
			if (typeof waves !== 'undefined') stops.push([role, waves]);
			return stops;
		}, []),
	);

	const stopped = stopOf(signal.aborted, AbortSignal.any([failure.signal, stop.signal]));
	const report = buildReport({
		id,
		suite,
		globs,
		startedAt,
		mode,
		settings: invocation.settings,
		versions: invocation.versions,
		cases,
		runs,
		assertions: summarizeAssertions(checked, plan.dependents),
		generations: invocation.generations.values(),
		waves,
		maxRuns,
		stopped,
		cost: invocation.sandbox.ledger.totals,
		inputs: pinContext.inputs,
		pinned: pinContext.pinned,
		pinConflict: pinContext.conflict,
	});
	const file = await writeReport(root, harness, report);
	return { harness, file, report } satisfies HarnessReport;
}

/** What the waves of one role run with. */
interface Waves extends HarnessProgress {
	readonly roots: ReadonlyMap<string, PlannedTurn>;

	readonly invocation: Invocation;
	readonly failure: AbortController;
	readonly maxRuns: number;
	/** The chains of the cases of the role. */
	readonly chains: readonly Chain<Case>[];
}

type WaveResult = Awaited<ReturnType<typeof runWaves>>;

/**
 * Runs the waves of one role in two stages. Each wave gives every case of the role the same number
 * of new runs. After the first wave, the planner sizes at most one more wave from its completed
 * runs, once, up to `maxRuns`. `lite` caps `maxRuns` at the first wave. It thus plans no second
 * wave. A stopped harness runs no further wave.
 */
async function runWaves(waves: Waves, role: Role) {
	const { roots, chains } = waves;
	const ids = new Set(chains.values().map(({ case: { id } }) => id));

	const { records, stopped } = await runWave(waves, { first: 1, last: FIRST_WAVE });
	if (stopped) {
		return { role, records };
	}

	let sized = sizedCasesOf(ids, records, roots);
	const runs = await planRuns(waves, role, sized, ids.size);
	if (runs > FIRST_WAVE) {
		const { records: additional, stopped } = await runWave(waves, {
			first: FIRST_WAVE + 1,
			last: runs,
		});
		records.push(...additional);
		if (stopped) return { role, records };
		sized = sizedCasesOf(ids, records, roots);
	}

	const stop = waveStopOf(sized, { runs, maxRuns: waves.maxRuns });
	return { role, records, waves: stop };
}

/**
 * The stored run count of the sessions of the first wave, or else a new one. An edit of a grader
 * thus changes no run count. A rerun of the same sessions plans no other wave.
 */
async function planRuns(
	{ invocation, maxRuns, chains }: Waves,
	role: Role,
	cases: readonly SizedCase[],
	selected: number,
) {
	const marks = chains.map(chain => {
		const generation = invocation.generations.get(chain);
		if (typeof generation === 'undefined') {
			throw new TypeError('Missing First Wave Generation.');
		}
		return generation.mark;
	});
	const key = planKey(role, marks, maxRuns);
	const { store } = invocation;
	const stored = await store.readPlan(key);
	return typeof stored === 'undefined'
		? await store.writePlan(key, plannedRuns(cases, { runs: FIRST_WAVE, maxRuns }, selected))
		: stored.runs;
}

/** One wave: the given attempts of every chain of the role, side by side. */
async function runWave(
	{ invocation, failure, chains, onPlanned, onFinished }: Waves,
	attempts: Attempts,
) {
	const planned = chains.length * (attempts.last - attempts.first + 1);
	onPlanned(planned);

	const records = await settleAll(
		chains.map(
			async chain => await runChain(invocation, chain, { attempts, failure, onFinished }),
		),
	);
	const completed = records.filter(rows => rows !== null).flat();
	if (completed.length < planned) onPlanned(completed.length - planned);
	return { records: completed, stopped: invocation.signal.aborted || records.includes(null) };
}
