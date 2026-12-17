import { basename, join } from 'node:path';

import type { Harness } from '#adapter/harness.ts';

import { markOf, runAttempt } from './attempt.ts';
import { CONDITIONS } from './condition.ts';
import { createTemplate } from './database.ts';
import type { Case } from './discover/index.ts';
import { observationDigests } from './generation.ts';
import { codeDigests, graderSources, judgeDigests } from './grade/index.ts';
import { Homes } from './homes.ts';
import type { Invocation, ObservedCopy } from './invocation.ts';
import { Ledger } from './ledger.ts';
import { ChainLocks, lockChain } from './lock/index.ts';
import { Memo } from './memo.ts';
import { maxRunsOf, type Mode } from './mode.ts';
import {
	caseDefinition,
	pinConflictOf,
	readPin,
	realFilesOf,
	sharedFilesOf,
	type PinConflict,
	type PlannedInputs,
} from './pin/index.ts';
import {
	attemptsOf,
	planChains,
	planKey,
	type AttemptJob,
	type Attempts,
	type Chain,
	type PlannedTurn,
} from './plan/index.ts';
import { harnessCopies, prepareSuite, type SuiteSource } from './prepare.ts';
import { createReportId } from './report-id.ts';
import {
	buildReport,
	recordingRoots,
	writeReport,
	type InterruptedRun,
	type Report,
	type RunRecord,
} from './report.ts';
import { ROLES, type Role } from './role.ts';
import { Scheduler } from './schedule.ts';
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
import { RateLimitedError, stopOf, type RateLimit } from './stop.ts';
import { Store, type ChainGeneration } from './store.ts';
import { TemporaryDirectory } from './temporary.ts';
import { recordTurn } from './turn.ts';
import { FIRST_WAVE } from './wave.ts';

export const REFRESH_SCOPES = ['all', ...CONDITIONS] as const;

export interface RunOptions extends SuiteSource {
	readonly mode: Mode;
	/** Selects the cases whose ID or group matches one of them; without a glob, every case of the suite runs. */
	readonly globs: readonly string[];
	/** The environment of the host. The harness takes its credentials and nothing else from it. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** Replaces selected chains and their recordings in all conditions or in the named condition. */
	readonly refresh?: (typeof REFRESH_SCOPES)[number];
	/** Finished runs stay in the cache and in the report. */
	readonly signal: AbortSignal;
	readonly onRun: (run: RunRecord, progress: Progress) => void;
	/** Receives each conflict with a pin before any session runs. */
	readonly onPinConflict: (conflict: PinConflict) => void;
}

/**
 * How many of the runs planned so far for every harness have finished, this one included. It also
 * holds the harness of this one. Each wave raises the total.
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
	'root' | 'refreshConditions' | 'servers' | 'templates' | 'listings' | 'starts' | 'codeDigests'
> {
	readonly mode: Mode;
	/** The copy of every plugin of the plugin source under the scope of each harness by plugin name and then by harness ID. */
	readonly plugins: ReadonlyMap<string, ReadonlyMap<string, ObservedCopy>>;
	readonly env: RunOptions['env'];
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
	/** The most runs of each case in each condition that the waves of a role plan, which the mode caps. */
	readonly maxRuns: number;
	readonly scheduler: Scheduler;
	/** The files that each case shares with the plugins that it loads. */
	readonly sharedFiles: Memo<Case, Promise<readonly string[]>>;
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
	refresh,
	signal,
	onRun,
	onPinConflict,
}: RunOptions) {
	await using temporary = await TemporaryDirectory.create('ascendo-');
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

	const sources = {
		root,
		suite,
		modules,
		plugins: new Map(loaded.plugins.map(plugin => [plugin.name, plugin])),
		files: new Memo(realFilesOf),
	};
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
		startedAt: Temporal.Now.instant().toString({ smallestUnit: 'second' }),
		concurrency: config.concurrency,
		votes: config.judge.votes,
		maxRuns: maxRunsOf(mode, config.maxRuns),
		scheduler: new Scheduler(config.concurrency),
		plugins,
		servers,
		templates: new Memo(async server => await createTemplate(server, config.database)),
		listings,
		starts,
		codeDigests: codeDigests(servers, graderSources(modules)),
		sharedFiles: new Memo(async evalCase => await sharedFilesOf(sources, evalCase)),
	};

	// Every harness reads its pin before any session runs, so that a broken pin costs nothing.
	const started = await Promise.all(
		harnessesOf(config).reduce<Promise<StartedHarness>[]>((starts, harness) => {
			const own = cases.filter(({ harness: set }) => set.has(harness.id));
			if (own.length > 0) starts.push(startHarness(shared, harness, own));
			return starts;
		}, []),
	);
	for (const {
		pinContext: { conflict },
	} of started) {
		if (typeof conflict !== 'undefined') onPinConflict(conflict);
	}

	let total = 0;
	let finished = 0;
	return await Promise.all(
		started.map(
			async each =>
				await runHarness(shared, each, {
					onPlanned(count) {
						total += count;
					},
					onFinished(run) {
						onRun(run, { finished: ++finished, total, harness: each.harness });
					},
				}),
		),
	);
}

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
		scheduler,
		plugins: copies,
		servers,
		templates,
		listings,
		starts,
		codeDigests,
		sharedFiles,
	}: SharedRun,
	harness: Harness,
	cases: readonly Case[],
) {
	const judgeHarness = judgeOf(harness);
	const [run, judge] = await Promise.all([harness.version(), judgeHarness.version()]);
	const versions = { run, judge };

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
	const store = new Store(root, harness.id);
	const settings = resolveSettings(harness, { concurrency, votes });
	// The memos of the generations and the recordings call back into the invocation that holds them.
	const invocation: Invocation = {
		root,
		directory,
		settings,
		runtime: harness.runtime,
		plugins,
		digests: observationDigests(plugins.values(), servers.values()),
		servers,
		refreshConditions,
		sandbox: { sessions, judges, ledger: new Ledger() },
		store,
		scheduler: scheduler.slotsFor(halt),
		homes: new Homes(join(homes, 'agents')),
		judges: join(homes, 'judges'),
		recordingCopies: join(homes, 'recordings'),
		signal: halt,
		versions,
		templates,
		listings,
		starts,
		codeDigests,
		judgeDigests: judgeDigests(settings.judge),
		generations: new ChainLocks<ChainGeneration>(
			async chain => await lockChain(store.sessionChain(chain), halt),
		),
		recordings: new Memo(async job => await recordTurn(invocation, job)),
	};

	return {
		harness: harness.id,
		invocation,
		stop,
		cases,
		chains: planChains({ cases, conditions: CONDITIONS }),
		pinContext: await pinContextOf(invocation, sharedFiles, cases),
	};
}

type StartedHarness = Awaited<ReturnType<typeof startHarness>>;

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
	{ harness, invocation, stop, cases, chains, pinContext }: StartedHarness,
	progress: HarnessProgress,
) {
	const roots = recordingRoots(cases);

	const roles = await Promise.all(
		ROLES.reduce<ReturnType<typeof runWaves>[]>((running, role) => {
			const own = chains.filter(({ case: { role: caseRole } }) => caseRole === role);
			if (own.length > 0) {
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
		roles.reduce<RoleWaves[]>((stops, { role, waves: stop }) => {
			if (typeof stop !== 'undefined') stops.push([role, stop]);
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
		generations: invocation.generations.values(),
		waves,
		maxRuns,
		stopped,
		cost: invocation.sandbox.ledger.totals,
		inputs: pinContext.inputs,
		pinned: pinContext.pinned,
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

/**
 * Runs the waves of one role in two stages. Each wave gives every case of the role the same number
 * of new runs. After the first wave, the planner sizes at most one more wave from its completed
 * runs, once, up to `maxRuns`. `lite` caps `maxRuns` at the first wave. It thus plans no second
 * wave. A stopped harness runs no further wave.
 */
async function runWaves(waves: Waves, role: Role) {
	const { invocation, roots, chains } = waves;
	const ids = new Set(chains.values().map(({ case: { id } }) => id));

	const records = await runWave(waves, { first: 1, last: FIRST_WAVE });
	if (isHalted(invocation)) return { role, records };

	let sized = sizedCasesOf(ids, records, roots);
	const runs = await planRuns(waves, role, sized, ids.size);

	if (runs > FIRST_WAVE) {
		records.push(...(await runWave(waves, { first: FIRST_WAVE + 1, last: runs })));
		if (isHalted(invocation)) return { role, records };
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
	const marks = await Promise.all(chains.map(async chain => await markOf(invocation, chain)));
	const key = planKey(role, marks, maxRuns);

	const { store } = invocation;
	const stored = await store.readPlan(key);
	return typeof stored === 'undefined'
		? await store.writePlan(key, plannedRuns(cases, { runs: FIRST_WAVE, maxRuns }, selected))
		: stored.runs;
}

/** Read after each wave because a stop can arrive while the sessions of a wave run. */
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
async function pinContextOf(
	invocation: Invocation,
	sharedFiles: SharedRun['sharedFiles'],
	cases: readonly Case[],
) {
	const { run } = invocation.settings;
	const [definitions, pinned] = await Promise.all([
		Promise.all(
			cases.map(async evalCase => {
				const [digest, shared] = await Promise.all([
					caseDefinition(invocation, evalCase),
					sharedFiles.get(evalCase),
				]);
				return [evalCase.id, { digest, plugins: evalCase.plugins, shared }] as const;
			}),
		),
		readPin(invocation.root, run.harness),
	]);

	const inputs = {
		plugins: Object.fromEntries(
			invocation.plugins.values().map(({ name, scope, digests }) => [
				name,
				{
					full: digests.full,
					surface: digests.surface,
					scope: digests.scope,
					executes: scope.executes,
					excerpts: Object.fromEntries(digests.excerpts),
				},
			]),
		),
		run,
		definitions: Object.fromEntries(definitions),
	} satisfies PlannedInputs;
	return { inputs, pinned, conflict: pinConflictOf(run.harness, inputs, pinned) };
}

/** The other attempts still report. One failure thus costs only its own run. */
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

export {
	disclosureText,
	disclosureWarnings,
	excerptLabel,
	pessimizationText,
	pessimizationWarnings,
	type DisclosureWarning,
	type Warning,
	type FinishedRun,
	type Report,
	type ReportedCase,
	type RunRecord,
	type SizedVerdict,
	type Sizing,
} from './report.ts';
export type { Cause, Disclosure, Pessimization, PessimizationReason } from './observe/index.ts';
export type { ChosenGeneration, Reuse } from './generation.ts';
export {
	graderComparisons,
	passDrops,
	pluginReadings,
	type GraderComparison,
	type PluginReading,
	type PassDrop,
} from './diagnostics.ts';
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
	WaveStop,
} from './score/index.ts';
export {
	InvalidPinError,
	PinConflictError,
	pinConflictText,
	listPins,
	pinReport,
	selectPin,
	PinSourceError,
	type PinConflict,
	type Pin,
	type PinChange,
	type PinComparison,
	type PinInputs,
	type Rejection,
	type SettingChange,
} from './pin/index.ts';
export {
	PARTS,
	partLabel,
	staleText,
	type HarnessVersions,
	type RunVersions,
	type StaleRuns,
} from './stale.ts';
export type { Mode } from './mode.ts';
export type { Role } from './role.ts';
export { conditionLabel } from './condition.ts';
export { roleLabel, roleTitle, ROLES } from './role.ts';
export type { KindTotals } from './ledger.ts';
export { shortReportId } from './report-id.ts';
