import { basename, join } from 'node:path';

import type { Harness } from '#adapter/harness.ts';
import { artifactsDirectory } from '#artifacts.ts';
import { compareCodeUnits } from '#order.ts';

import { listTools } from './agent/index.ts';
import { openChain, runAttempt, type ChainGeneration } from './attempt.ts';
import { CONDITIONS } from './condition.ts';
import { createTemplate } from './database.ts';
import { digestValue, digestWithImports, ImportRecorder } from './digest/index.ts';
import { discoverSuite, type Case, type DiscoveredPlugin } from './discover/index.ts';
import { readUnless } from './files.ts';
import { observationDigests } from './generation.ts';
import { digestGrader } from './grade/index.ts';
import { Homes } from './homes.ts';
import type { Invocation, ObservedCopy } from './invocation.ts';
import { Ledger } from './ledger.ts';
import { Memo } from './memo.ts';
import { maxRunsOf, type Mode } from './mode.ts';
import { pathTrieOf } from './observe/mention.ts';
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
	type AttemptJob,
	type Attempts,
	type Chain,
} from './plan/index.ts';
import {
	copyPlugins,
	loadPlugins,
	scopeCopy,
	type LoadedSource,
	type Plugin,
} from './plugin/index.ts';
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
import { FIRST_WAVE, plannedRuns, reasonOf, sizedCasesOf, type SizedCase } from './score/index.ts';
import { selectCases } from './select.ts';
import { harnessesOf, judgeOf, resolveSettings } from './settings.ts';
import { copyStarts } from './starts.ts';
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
	/** The environment of the host. The harness takes its credentials and nothing else from it. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** Runs every selected session again instead of reusing the cache. It also records every turn that it continues again. */
	readonly force: boolean;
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
	| 'root'
	| 'force'
	| 'servers'
	| 'database'
	| 'templates'
	| 'listings'
	| 'starts'
	| 'graderDigests'
	| 'checkDigests'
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
	/** One report ID for the reports of every harness, so that `asc pin <id>` pins them together. */
	readonly id: string;
	readonly suite: string;
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly concurrency: number;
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
	force,
	signal,
	onRun,
	onPinConflict,
}: RunOptions) {
	const loaded = await loadPlugins({
		source,
		root,
		reserved: [suite, artifactsDirectory(root)],
	});
	await using temporary = await TemporaryDirectory.create('ascendo-');
	const { path: directory } = temporary;
	// No harness ID has a plus sign, so that no directory of a harness has one of these names.
	const {
		config,
		servers,
		cases: discovered,
		modules,
		plugins,
	} = await discoverCopies(suite, loaded, join(directory, '+plugins'));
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
		force,
		signal,
		failure: new AbortController(),
		directory,
		id: createReportId(),
		suite: basename(suite),
		globs,
		startedAt: Temporal.Now.instant().toString({ smallestUnit: 'second' }),
		concurrency: config.concurrency,
		maxRuns: maxRunsOf(mode, config.maxRuns),
		scheduler: new Scheduler(config.concurrency),
		plugins,
		servers: new Map(
			await Promise.all(
				servers.map(async server => {
					const digest = await digestWithImports(modules, suite, [
						`+servers/${server.id}`,
					]);
					return [server.id, { server, digest }] as const;
				}),
			),
		),
		database: config.database,
		templates: new Memo(async server => await createTemplate(server, config.database)),
		listings: new Memo(({ tools }) => listTools(tools)),
		starts,
		graderDigests: new Memo(
			async ({ directory: own }) => await digestWithImports(modules, own, ['+graders']),
		),
		checkDigests: new Memo(async file => await digestGrader(modules, file)),
		sharedFiles: new Memo(async evalCase => await sharedFilesOf(sources, evalCase)),
	};

	// Every harness reads its pin before any session runs, so that a broken pin costs nothing.
	const started = await Promise.all(
		harnessesOf(config).flatMap(harness => {
			const own = cases.filter(
				({ harness: set }) => typeof set === 'undefined' || set.includes(harness.id),
			);
			return own.length === 0 ? [] : [startHarness(shared, harness, own)];
		}),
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
		force,
		signal,
		failure,
		directory,
		concurrency,
		scheduler,
		plugins: copies,
		servers,
		database,
		templates,
		listings,
		starts,
		graderDigests,
		checkDigests,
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
	// The memos of the generations and the recordings call back into the invocation that holds them.
	const invocation: Invocation = {
		root,
		settings: resolveSettings(harness, concurrency),
		plugins,
		digests: observationDigests(plugins.values()),
		servers,
		force,
		sandbox: { sessions, judges, ledger: new Ledger() },
		database,
		store: new Store(root, harness.id),
		scheduler: scheduler.slotsFor(halt),
		homes: new Homes(join(homes, 'agents')),
		judges: join(homes, 'judges'),
		signal: halt,
		versions,
		templates,
		listings,
		starts,
		graderDigests,
		checkDigests,
		generations: new Map<string, Promise<ChainGeneration>>(),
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

/** Every copy with its plugin scope for the harness, which discovery checked for every harness of the suite. */
function harnessCopies(copies: SharedRun['plugins'], harness: string) {
	return new Map(
		copies.entries().map(([name, byHarness]) => {
			const copy = byHarness.get(harness);
			if (typeof copy !== 'undefined') return [name, copy] as const;
			throw new TypeError(
				`Discovery gave plugin ${name} no plugin scope for the harness ${harness}.`,
			);
		}),
	);
}

/**
 * Copies the plugins and discovers the suite on the copies. The scopes and the digests read the
 * copy, so that an edit of the source during the invocation changes neither. Only this call holds
 * the bytes of the copies. Each copy is hashed once. The copies that it returns keep no bytes.
 */
async function discoverCopies(suite: string, loaded: LoadedSource<Plugin>, directory: string) {
	const copies = await copyPlugins(loaded, directory);
	const { scopes, ...discovered } = await discoverWithImports(suite, copies);
	const plugins = new Map(
		copies.map(copy => {
			const trie = pathTrieOf(copy.files);
			const own = scopes.entries().flatMap(([harness, byName]) => {
				const scope = byName.get(copy.name);
				return typeof scope === 'undefined' ? [] : [[harness, scope] as const];
			});
			const byHarness = scopeCopy(copy, own)
				.entries()
				.map(
					([harness, scoped]) =>
						[harness, { ...scoped, trie } satisfies ObservedCopy] as const,
				);
			return [copy.name, new Map(byHarness)] as const;
		}),
	);
	return { ...discovered, plugins };
}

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
	const roles = await Promise.all(
		ROLES.flatMap(role => {
			const own = chains.filter(({ case: { role: caseRole } }) => caseRole === role);
			return own.length === 0
				? []
				: [runWaves({ invocation, failure, maxRuns, chains: own, ...progress }, role)];
		}),
	);
	const runs = roles.flatMap(({ records }) => records);
	const waves = new Map(
		roles.flatMap(({ role, waves: stop }) =>
			typeof stop === 'undefined' ? [] : [[role, stop] as const],
		),
	);

	const stopped = stopOf(signal.aborted, AbortSignal.any([failure.signal, stop.signal]));
	// A lookup that failed has already failed its attempts. That stopped the harness.
	const lookups = await Promise.allSettled(invocation.generations.values());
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
		generations: lookups.flatMap(lookup =>
			lookup.status === 'fulfilled' ? [lookup.value] : [],
		),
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
	const ids = new Set<string>();
	for (const { case: evalCase } of waves.chains) ids.add(evalCase.id);

	const { invocation } = waves;
	const records = await runWave(waves, { first: 1, last: FIRST_WAVE });
	if (isHalted(invocation)) return { role, records };

	const runs = await planRuns(waves, role, sizedCasesOf(ids, records));
	if (runs > FIRST_WAVE) {
		records.push(...(await runWave(waves, { first: FIRST_WAVE + 1, last: runs })));
		if (isHalted(invocation)) return { role, records };
	}

	const reason = reasonOf(sizedCasesOf(ids, records), { runs, maxRuns: waves.maxRuns });
	return { role, records, waves: { runs, reason } satisfies WaveStop };
}

/**
 * The stored run count of the sessions of the first wave, or else a new one. An edit of a grader
 * thus changes no run count. A rerun of the same sessions plans no other wave.
 */
async function planRuns(
	{ invocation, maxRuns, chains }: Waves,
	role: Role,
	cases: readonly SizedCase[],
) {
	const keys = await Promise.all(
		chains.map(async chain => {
			const { key } = await openChain(invocation, chain);
			return key;
		}),
	);
	const key = digestValue({
		role,
		sessions: keys.toSorted(compareCodeUnits),
		firstWave: FIRST_WAVE,
		maxRuns,
	});

	const { store, force } = invocation;
	const stored = await readUnless(force, async () => await store.readPlan(key));
	if (typeof stored !== 'undefined') return stored.runs;

	const runs = plannedRuns(cases, { runs: FIRST_WAVE, maxRuns });
	await store.writePlan(key, runs);
	return runs;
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
					units: Object.fromEntries(digests.units),
				},
			]),
		),
		run,
		definitions: Object.fromEntries(definitions),
	} satisfies PlannedInputs;
	return { inputs, pinned, conflict: pinConflictOf(run.harness, pinned, inputs) };
}

/** Discovery loads every module of the suite, so that the recorder sees each of their imports. */
async function discoverWithImports(suite: string, plugins: readonly DiscoveredPlugin[]) {
	using recorder = new ImportRecorder(suite);
	const discovered = await discoverSuite(suite, plugins);

	return { ...discovered, modules: recorder.graph };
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
	pessimizationText,
	pessimizationWarnings,
	type FinishedRun,
	type Report,
	type ReportedCase,
	type RunRecord,
	type SizedVerdict,
	type Sizing,
	type WaveStop,
} from './report.ts';
export type { Cause, Pessimization, PessimizationReason } from './observe/index.ts';
export type { ChosenGeneration, Reuse } from './generation.ts';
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
	PinConflictError,
	pinConflictText,
	pinReport,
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
export { roleLabel, ROLES } from './role.ts';
export type { KindTotals } from './ledger.ts';
export { shortReportId } from './report-id.ts';
