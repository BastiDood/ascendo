import { homedir } from 'node:os';
import { basename, join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { settleAll } from '@ascendo/adapter/settle';
import type { RateLimit } from '@ascendo/core/harness';
import type { RunRecord } from '@ascendo/reporter';

import { writeReport } from '#report.ts';

import { runChain, type Running } from './attempt.ts';
import type { ChainRuns } from './chain-runs.ts';
import { CONDITIONS } from './condition.ts';
import type { EvaluationOptions, HarnessReport, InvocationEvent } from './contract.ts';
import { createTemplate } from './database.ts';
import type { Case, ConfigExport } from './discover/index.ts';
import { FinalWorkspaces } from './finals/index.ts';
import { codeDigests, graderSources, judgeDigests } from './grade/index.ts';
import type { Invocation, ObservedCopy } from './invocation.ts';
import { machineNames, restoring } from './leak.ts';
import { Ledger } from './ledger.ts';
import { maxRunsOf, type Mode } from './mode.ts';
import { preparePins, type PreparePin } from './pin/prepare/index.ts';
import { planChains, type Chain, type PlannedTurn } from './plan/index.ts';
import { checkStart } from './preflight.ts';
import { harnessCopies, prepareSuite } from './prepare.ts';
import { createReportId } from './report-id.ts';
import { buildReport, recordingRoots } from './report/index.ts';
import { observationDigests } from './reuse.ts';
import { ROLES, type Role } from './role.ts';
import { Scheduler } from './schedule.ts';
import { plannedRuns, sizedCasesOf, waveStopOf, type WaveStop } from './score/index.ts';
import { selectCases } from './select.ts';
import { AgentSettings, resolveSettings } from './settings.ts';
import { copyStarts } from './starts.ts';
import { RateLimitedError, stopOf } from './stop.ts';
import { Store } from './store.ts';
import { TemporaryDirectory } from './temporary.ts';
import { Turns } from './turns/index.ts';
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
	await using resources = new AsyncDisposableStack();
	const { path: directory } = resources.use(await TemporaryDirectory.forProject(root, resources));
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
		refreshConditions: CONDITIONS.filter(
			condition => refresh === 'all' || refresh === condition,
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
		codeDigests: codeDigests(graderSources(modules)),
		preparePin: preparePins({ root, suite, modules, plugins: loaded.plugins }),
	};

	// Every harness reads its pin before any session runs, so that a broken pin costs nothing.
	const started = await settleAll(
		config.harness.reduce<Promise<StartedHarness>[]>((starts, harness) => {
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
			started.flatMap(({ harness, running: { invocation, turns }, chains }) =>
				chains
					.values()
					.filter(({ turn }) => typeof turn !== 'undefined')
					.map(
						async chain =>
							await checkStart(turns.startOf(chain, FIRST_WAVE), {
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
						onEvent?.({
							type: 'planned',
							progress: { finished, total, harness: each.harness },
						});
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
	harness: ConfigExport['harness'][number],
	cases: readonly Case[],
) {
	const judgeHarness = harness.judge ?? harness;
	const version = harness.version();
	const [run, judge] = await Promise.all([
		version,
		judgeHarness === harness ? version : judgeHarness.version(),
	]);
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
	const names = machineNames();
	const restore = restoring({ ...machine, spell: sessions.spell }, names);
	const store = new Store(root, harness.id, restore);
	const settings = resolveSettings(harness, { concurrency, votes });

	const invocation: Invocation = {
		root,
		machine,
		restore,
		restoreScore:
			judges === sessions ? restore : restoring({ ...machine, spell: judges.spell }, names),
		directory,
		settings,
		agentSettings: new AgentSettings(settings.run),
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
		finals: new FinalWorkspaces(join(homes, '+finals')),
		signal: halt,
		versions: { run, judge },
		templates,
		listings,
		starts,
		codeDigests,
		judgeDigests: judgeDigests(settings.judge),
		names,
		voteOrder: judgeHarness.scheduling?.votes ?? 'first-then-parallel',
	};
	const chains = planChains({
		cases,
		conditions: CONDITIONS,
		runs: invocation.runs,
		preflight,
		voteOrder: invocation.voteOrder,
	});
	return {
		harness: harness.id,
		running: {
			invocation,
			turns: new Turns(invocation),
			opened: new Map<Chain<Case>, ChainRuns>(),
		} satisfies Running,
		stop,
		cases,
		chains,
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
	{ harness, running, stop, cases, chains, pinContext }: StartedHarness,
	progress: HarnessProgress,
) {
	const { invocation, turns, opened } = running;
	const roots = recordingRoots(cases);

	const roles = await settleAll(
		ROLES.reduce<Promise<WaveResult>[]>((started, role) => {
			const own = chains.filter(({ case: { role: caseRole } }) => caseRole === role);
			if (own.length > 0 && !invocation.signal.aborted) {
				started.push(
					runWaves({ running, failure, maxRuns, chains: own, roots, ...progress }, role),
				);
			}
			return started;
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
		recordings: await turns.recordings(opened),
		chains: opened,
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

	readonly running: Running;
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

	const first = await runWave(waves, { runs: FIRST_WAVE, before: 0 });
	if (first.stopped) return { role, records: first.records };

	const planned = plannedRuns(
		sizedCasesOf(ids, first.records, roots),
		{ runs: FIRST_WAVE, maxRuns: waves.maxRuns },
		ids.size,
	);
	const runs = Math.max(planned, storedRuns(waves));
	const { records, stopped } =
		runs > FIRST_WAVE ? await runWave(waves, { runs, before: FIRST_WAVE }) : first;
	if (stopped) return { role, records };

	const sized = sizedCasesOf(ids, records, roots);
	const stop = waveStopOf(sized, { runs, maxRuns: waves.maxRuns });
	return { role, records, waves: stop };
}

/**
 * The runs that every chain of the role already has. An edit of a grader can change the planned
 * runs. The role never counts fewer runs than an earlier invocation paid for.
 */
function storedRuns({ running: { opened }, chains, maxRuns }: Waves) {
	let runs = maxRuns;
	for (const chain of chains) {
		const own = opened.get(chain);
		// An assertion blocked the case.
		if (typeof own !== 'undefined') runs = Math.min(runs, own.entries.length);
	}
	return runs;
}

interface Wave {
	/** The runs of each case in each condition after the wave. */
	readonly runs: number;
	/** Those before it. */
	readonly before: number;
}

/** Brings every chain of the role to the runs of the wave, side by side. */
async function runWave(
	{ running, failure, chains, onPlanned, onFinished }: Waves,
	{ runs, before }: Wave,
) {
	const planned = runs - before;
	onPlanned(chains.length * planned);

	const results = await settleAll(
		chains.map(async chain => {
			const records = await runChain(running, chain, {
				runs,
				failure,
				onPlanned,
				onFinished,
			});
			// An assertion blocked the case. None of its runs will finish.
			if (records === null) onPlanned(-planned);
			return records;
		}),
	);
	return {
		records: results.filter(records => records !== null).flat(),
		stopped: running.invocation.signal.aborted || results.includes(null),
	};
}
