import { basename, join } from 'node:path';

import type { Harness } from '#adapter/harness.ts';
import { artifactsDirectory } from '#artifacts.ts';

import { listTools } from './agent/index.ts';
import { runAttempt } from './attempt.ts';
import { createTemplate } from './database.ts';
import { digestPaths, digestWithImports, ImportRecorder } from './digest/index.ts';
import { discoverSuite, type Case } from './discover/index.ts';
import { Homes } from './homes.ts';
import type { Invocation } from './invocation.ts';
import { Ledger } from './ledger.ts';
import { Memo } from './memo.ts';
import { planOf, type Mode } from './mode.ts';
import { caseDefinition, readPin, type PinInputs } from './pin/index.ts';
import {
	attemptsOf,
	planChains,
	type AttemptJob,
	type Attempts,
	type Chain,
} from './plan/index.ts';
import { loadPlugins, type Plugin } from './plugin/index.ts';
import { createReportId } from './report-id.ts';
import {
	buildReport,
	writeReport,
	type InterruptedRun,
	type Report,
	type RunRecord,
	type WaveStop,
} from './report.ts';
import { ROLES, type Role } from './role.ts';
import { Scheduler } from './schedule.ts';
import { decide, reasonOf, sizedCasesOf } from './score/index.ts';
import { selectCases } from './select.ts';
import { harnessesOf, judgeOf, resolveSettings } from './settings.ts';
import { RateLimitedError, stopOf, type RateLimit } from './stop.ts';
import { Store } from './store.ts';
import { TemporaryDirectory } from './temporary.ts';
import { recordTurn } from './turn.ts';

export interface RunOptions {
	/** Project directory; the store and the local output go to `<root>/.ascendo/`. */
	readonly root: string;
	readonly suite: string;
	/** A directory with `.claude-plugin/marketplace.json`, or one plugin. */
	readonly source: string;
	readonly mode: Mode;
	/** Selects the cases whose ID or group matches one of them; without a glob, every case of the suite runs. */
	readonly globs: readonly string[];
	/** The environment of the host, from which the harness takes its credentials and nothing else. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** Runs every selected session, and records every turn that it continues, again instead of reusing the cache. */
	readonly force: boolean;
	/** Finished runs stay in the cache and in the report. */
	readonly signal: AbortSignal;
	readonly onRun: (run: RunRecord, progress: Progress) => void;
}

/**
 * How many of the runs planned so far for every harness have finished, this one included, and the
 * harness of this one. Each wave raises the total.
 */
export interface Progress {
	readonly finished: number;
	readonly total: number;
	readonly harness: string;
}

/** The report of one harness and the file that holds it. */
export interface HarnessReport {
	readonly harness: string;
	readonly file: string;
	readonly report: Report;
}

/** What every harness of the invocation shares: the suite, the scheduler, and the stop for a failure. */
interface SharedRun extends Pick<
	Invocation,
	| 'root'
	| 'force'
	| 'plugins'
	| 'database'
	| 'templates'
	| 'listings'
	| 'startDigests'
	| 'graderDigests'
> {
	readonly mode: Mode;
	readonly env: RunOptions['env'];
	readonly signal: AbortSignal;
	/** A failure in user code or in Ascendo stops every harness; a rate limit stops only its own. */
	readonly failure: AbortController;
	/** The one directory of the invocation, which holds a directory for each harness. */
	readonly directory: string;
	/** One report ID for the reports of every harness, so that `asc pin <id>` pins them together. */
	readonly id: string;
	readonly suite: string;
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly concurrency: number;
	/** The most runs of each case in each condition that the waves of a role plan. */
	readonly maxRuns: number;
	readonly scheduler: Scheduler;
	readonly pluginDigests: ReadonlyMap<string, string>;
	readonly servers: string;
}

/**
 * Runs the suite on each harness of `+config.ts` that runs a selected case, side by side on one
 * scheduler. Each has its own store, ledger, stop, report, and pin. Returns the report of each.
 */
export async function runSuite({
	root,
	suite,
	source,
	mode,
	globs,
	env,
	force,
	signal,
	onRun,
}: RunOptions) {
	const plugins = await loadPlugins({
		source,
		root,
		reserved: [suite, artifactsDirectory(root)],
	});
	const { config, cases: discovered, modules } = await discoverWithImports(suite, plugins);
	const cases = selectCases(discovered, globs);
	const [pluginDigests, servers] = await Promise.all([
		Promise.all(
			plugins.map(
				async ({ name, root: own, files }) =>
					[name, await digestPaths(own, files)] as const,
			),
		),
		digestWithImports(modules, suite, ['+servers']),
	]);

	await using directory = await TemporaryDirectory.create('ascendo-');
	const shared: SharedRun = {
		root,
		mode,
		env,
		force,
		signal,
		failure: new AbortController(),
		directory: directory.path,
		id: createReportId(),
		suite: basename(suite),
		globs,
		startedAt: Temporal.Now.instant().toString({ smallestUnit: 'second' }),
		concurrency: config.concurrency,
		maxRuns: config.maxRuns,
		scheduler: new Scheduler(config.concurrency),
		plugins: new Map(plugins.map(plugin => [plugin.name, plugin])),
		pluginDigests: new Map(pluginDigests),
		servers,
		database: config.database,
		templates: new Memo(async server => await createTemplate(server, config.database)),
		listings: new Memo(({ tools }) => listTools(tools)),
		startDigests: new Memo(
			async start => await digestWithImports(modules, start, ['+world.ts', '+workspace']),
		),
		graderDigests: new Memo(
			async ({ directory }) => await digestWithImports(modules, directory, ['+graders']),
		),
	};

	// Every harness reads its pin before any session runs, so that a broken pin costs nothing.
	const lanes = await Promise.all(
		harnessesOf(config).flatMap(harness => {
			const own = cases.filter(
				({ harness: set }) => typeof set === 'undefined' || set.includes(harness.id),
			);
			return own.length === 0 ? [] : [openLane(shared, harness, own)];
		}),
	);
	let total = 0;
	let finished = 0;
	return await Promise.all(
		lanes.map(
			async lane =>
				await runLane(shared, lane, {
					onPlanned(count) {
						total += count;
					},
					onFinished(run) {
						onRun(run, { finished: ++finished, total, harness: lane.harness });
					},
				}),
		),
	);
}

/** Starts one harness, plans its chains, and reads its pin, so that its runs only wait for slots. */
async function openLane(
	{
		root,
		mode,
		env,
		force,
		signal,
		failure,
		directory,
		concurrency,
		scheduler,
		plugins,
		pluginDigests,
		servers,
		database,
		templates,
		listings,
		startDigests,
		graderDigests,
	}: SharedRun,
	harness: Harness,
	cases: readonly Case[],
) {
	const judgeHarness = judgeOf(harness);
	const [version, judge] = await Promise.all([harness.version(), judgeHarness.version()]);

	const stop = new AbortController();
	const halt = AbortSignal.any([signal, failure.signal, stop.signal]);
	const host = {
		env,
		onRateLimit(limit: RateLimit) {
			stop.abort(new RateLimitedError(limit));
		},
	};
	const homes = join(directory, harness.id);
	const sessions = harness.start({ ...host, directory: homes });
	const judges =
		judgeHarness === harness
			? sessions
			: judgeHarness.start({ ...host, directory: join(directory, judgeHarness.id) });

	// The memo of the recordings calls back into the invocation that holds it.
	const invocation: Invocation = {
		root,
		settings: resolveSettings(harness, concurrency),
		plugins,
		force,
		sandbox: { sessions, judges, ledger: new Ledger() },
		database,
		store: new Store(root, harness.id),
		scheduler: scheduler.slotsFor(halt),
		homes: new Homes(join(homes, 'agents')),
		judges: join(homes, 'judges'),
		signal: halt,
		digests: {
			harness: version,
			judge,
			plugins: pluginDigests,
			servers,
		},
		templates,
		listings,
		startDigests,
		graderDigests,
		recordings: new Memo(async job => await recordTurn(invocation, job)),
	};

	const plan = planOf(mode);
	return {
		harness: harness.id,
		invocation,
		stop,
		cases,
		plan,
		chains: planChains({ cases, conditions: plan.conditions }),
		pinContext: await pinContextOf(invocation, harness.id, cases),
	};
}

type Lane = Awaited<ReturnType<typeof openLane>>;

/** What a lane reports while its waves run. */
interface LaneProgress {
	readonly onPlanned: (count: number) => void;
	readonly onFinished: (run: RunRecord) => void;
}

/** The roles of a lane run their waves side by side on the shared scheduler. */
async function runLane(
	{ root, id, suite, globs, startedAt, mode, signal, failure, maxRuns }: SharedRun,
	{ harness, invocation, stop, cases, plan, chains, pinContext }: Lane,
	progress: LaneProgress,
) {
	const roles = await Promise.all(
		ROLES.flatMap(role => {
			const own = chains.filter(({ case: { role: caseRole } }) => caseRole === role);
			return own.length === 0
				? []
				: [
						runWaves(
							{ invocation, failure, plan, maxRuns, chains: own, ...progress },
							role,
						),
					];
		}),
	);
	const runs = roles.flatMap(({ records }) => records);
	const waves = new Map(
		roles.flatMap(({ role, waves: stop }) =>
			typeof stop === 'undefined' ? [] : [[role, stop] as const],
		),
	);

	const stopped = stopOf(signal.aborted, AbortSignal.any([failure.signal, stop.signal]));
	const report = buildReport({
		id,
		suite,
		globs,
		startedAt,
		mode,
		settings: invocation.settings,
		cases,
		runs,
		waves,
		maxRuns,
		stopped,
		cost: invocation.sandbox.ledger.totals,
		...pinContext,
	});
	const file = await writeReport(root, harness, report);

	return { harness, file, report } satisfies HarnessReport;
}

/** What the waves of one role run with. */
interface Waves extends LaneProgress {
	readonly invocation: Invocation;
	readonly failure: AbortController;
	readonly plan: Lane['plan'];
	readonly maxRuns: number;
	/** The chains of the cases of the role. */
	readonly chains: readonly Chain<Case>[];
}

/**
 * Runs the waves of one role in two stages. Each wave gives every case of the role the same number
 * of new runs. After the first wave of `full`, the planner sizes at most one more wave from its
 * completed runs, once. `lite` runs one wave, and a stopped lane runs no further wave.
 */
async function runWaves(waves: Waves, role: Role) {
	const { invocation, plan, maxRuns, chains } = waves;
	const ids = [...new Set(chains.map(({ case: { id: caseId } }) => caseId))];

	const first = await runWave(waves, { first: 1, last: plan.firstWave });
	if (!plan.adaptive || isHalted(invocation)) return { role, records: first };

	const decision = decide(sizedOf(ids, first), { runs: plan.firstWave, maxRuns });
	if (decision.kind === 'stop') {
		const stop = { runs: plan.firstWave, reason: decision.reason } satisfies WaveStop;
		return { role, records: first, waves: stop };
	}

	const second = await runWave(waves, { first: plan.firstWave + 1, last: decision.runs });
	const records = [...first, ...second];
	if (isHalted(invocation)) return { role, records };

	const reason = reasonOf(sizedOf(ids, records), { runs: decision.runs, maxRuns });
	return { role, records, waves: { runs: decision.runs, reason } satisfies WaveStop };
}

/** The counted cases of a role, from the runs that a stop did not interrupt. */
function sizedOf(ids: readonly string[], records: readonly RunRecord[]) {
	return sizedCasesOf(
		ids,
		records.filter(run => run.status !== 'interrupted'),
	);
}

/** Read after each wave, since a stop can arrive while the sessions of a wave run. */
function isHalted({ signal }: Invocation) {
	return signal.aborted;
}

/** One wave: the given attempts of every chain of the role, side by side. */
async function runWave(
	{ invocation, failure, chains, onPlanned, onFinished }: Waves,
	attempts: Attempts,
) {
	const jobs = attemptsOf(chains, attempts);
	onPlanned(jobs.length);
	return await Promise.all(
		jobs.map(async job => {
			const run = await attemptOrInterrupt(invocation, job, failure);
			onFinished(run);
			return run;
		}),
	);
}

/** What the invocation compares with the pin. The definitions read the same memoized digests as the session keys. */
async function pinContextOf(invocation: Invocation, harness: string, cases: readonly Case[]) {
	const { root, digests, settings } = invocation;
	const [definitions, pinned] = await Promise.all([
		Promise.all(
			cases.map(
				async evalCase =>
					[evalCase.id, await caseDefinition(invocation, evalCase)] as const,
			),
		),
		readPin(root, harness),
	]);
	const inputs = {
		harness: digests.harness,
		plugins: Object.fromEntries(digests.plugins),
		run: settings.run,
		definitions: Object.fromEntries(definitions),
	} satisfies PinInputs;
	return { inputs, pinned };
}

/** Discovery loads every module of the suite, so that the recorder sees each of their imports. */
async function discoverWithImports(suite: string, plugins: readonly Plugin[]) {
	using recorder = new ImportRecorder(suite);
	const discovered = await discoverSuite(suite, plugins);

	return { ...discovered, modules: recorder.graph };
}

/** The other attempts still report, so one failure costs only its own run. */
async function attemptOrInterrupt(
	invocation: Invocation,
	job: AttemptJob<Case>,
	failure: AbortController,
) {
	try {
		return await runAttempt(invocation, job);
	} catch (error) {
		// Every other attempt fails with the stop that the first failure caused.
		if (!invocation.signal.aborted) failure.abort(error);

		const { case: evalCase, condition, attempt } = job;
		return {
			case: evalCase.id,
			condition,
			attempt,
			status: 'interrupted',
		} satisfies InterruptedRun;
	}
}

export type {
	FinishedRun,
	FullReport,
	LiteReport,
	Report,
	RunRecord,
	SizedVerdict,
	Sizing,
	WaveStop,
} from './report.ts';
export type {
	CaseSummary,
	ConditionSummary,
	ComparedCaseSummary,
	ComparedRoleSummary,
	Flag,
	Interval,
	RoleSummary,
	RoleVerdict,
	SizingReason,
	SuiteSummary,
	Verdict,
} from './score/index.ts';
export {
	InvalidPinError,
	pinReport,
	PinSourceError,
	type FullPinComparison,
	type Pin,
	type PinChange,
	type PinComparison,
	type PinInputs,
	type Rejection,
	type SettingChange,
} from './pin/index.ts';
export type { Mode } from './mode.ts';
export type { Role } from './role.ts';
export { roleLabel, ROLES } from './role.ts';
export type { KindTotals } from './ledger.ts';
export { shortReportId } from './report-id.ts';
