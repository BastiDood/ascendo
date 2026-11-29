import { basename, join } from 'node:path';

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
import { planJobs, type AttemptJob } from './plan/index.ts';
import { loadPlugins, type Plugin } from './plugin/index.ts';
import { createReportId } from './report-id.ts';
import { buildReport, writeReport, type InterruptedRun, type RunRecord } from './report.ts';
import { Scheduler } from './schedule.ts';
import { judgeOf, resolveSettings } from './settings.ts';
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
	/** The environment of the host, from which the harness takes its credentials and nothing else. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** Runs every session again instead of reusing the cache. */
	readonly force: boolean;
	/** Finished runs stay in the cache and in the report. */
	readonly signal: AbortSignal;
	readonly onRun: (run: RunRecord, progress: Progress) => void;
}

/** How many of the planned runs have finished, this one included. */
export interface Progress {
	readonly finished: number;
	readonly total: number;
}

export async function runSuite({
	root,
	suite,
	source,
	mode,
	env,
	force,
	signal,
	onRun,
}: RunOptions) {
	const plugins = await loadPlugins(source);
	const { config: suiteConfig, cases, modules } = await discoverWithImports(suite, plugins);
	const settings = resolveSettings(suiteConfig);
	const judgeHarness = judgeOf(suiteConfig.harness);

	const [harness, judge, pluginDigests, servers] = await Promise.all([
		suiteConfig.harness.version(),
		judgeHarness.version(),
		Promise.all(
			plugins.map(
				async ({ name, root: path, components }) =>
					[name, await digestPaths(path, components)] as const,
			),
		),
		digestWithImports(modules, suite, ['servers']),
	]);
	const startedAt = Temporal.Now.instant().toString({ smallestUnit: 'second' });

	// One directory of the invocation holds the home of every session, below the directory of its
	// harness.
	await using directory = await TemporaryDirectory.create('ascendo-');
	const { id: harnessId } = suiteConfig.harness;
	const homes = join(directory.path, harnessId);
	// A rate limit or a failure in user code stops every other session of the invocation.
	const stop = new AbortController();
	const halt = AbortSignal.any([signal, stop.signal]);
	const host = {
		env,
		onRateLimit(limit: RateLimit) {
			stop.abort(new RateLimitedError(limit));
		},
	};
	const sessions = suiteConfig.harness.start(host);
	const judges = judgeHarness === suiteConfig.harness ? sessions : judgeHarness.start(host);

	// The memo of the recordings calls back into the invocation that holds it.
	const invocation: Invocation = {
		root,
		settings,
		plugins: new Map(plugins.map(plugin => [plugin.name, plugin])),
		force,
		sandbox: { sessions, judges, ledger: new Ledger() },
		database: suiteConfig.database,
		store: new Store(root, harnessId),
		scheduler: new Scheduler(settings.concurrency, halt),
		homes: new Homes(join(homes, 'agents')),
		judges: join(homes, 'judges'),
		signal: halt,
		digests: { harness, judge, plugins: new Map(pluginDigests), servers },
		templates: new Memo(async server => await createTemplate(server, suiteConfig.database)),
		listings: new Memo(({ tools }) => listTools(tools)),
		startDigests: new Memo(
			async directory =>
				await digestWithImports(modules, directory, ['+world.ts', '+workspace']),
		),
		graderDigests: new Memo(
			async ({ directory }) => await digestWithImports(modules, directory, ['+graders']),
		),
		recordings: new Memo(async job => await recordTurn(invocation, job)),
	};

	// Before any session, so that a broken pin costs nothing.
	const pinContext = await pinContextOf(invocation, harnessId, cases);

	const plan = planOf(mode);
	const attempts = planJobs({ cases, ...plan });
	let finished = 0;
	const runs = await Promise.all(
		attempts.map(async job => {
			const run = await attemptOrInterrupt(invocation, job, stop);
			onRun(run, { finished: ++finished, total: attempts.length });
			return run;
		}),
	);

	const stopped = stopOf(signal.aborted, stop.signal);
	const report = buildReport({
		id: createReportId(),
		suite: basename(suite),
		startedAt,
		mode,
		settings,
		cases,
		runs,
		stopped,
		cost: invocation.sandbox.ledger.totals,
		...pinContext,
	});
	const file = await writeReport(root, harnessId, report);
	if (plan.prunes && typeof stopped === 'undefined') await invocation.store.prune();

	return { file, report };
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
	stop: AbortController,
) {
	try {
		return await runAttempt(invocation, job);
	} catch (error) {
		// Every other attempt fails with the stop that the first failure caused.
		if (!invocation.signal.aborted) stop.abort(error);

		const { case: evalCase, arm, attempt } = job;
		return { case: evalCase.id, arm, attempt, status: 'interrupted' } satisfies InterruptedRun;
	}
}

export type { FinishedRun, FullReport, LiteReport, Report, RunRecord } from './report.ts';
export type {
	ArmSummary,
	CaseSummary,
	ComparedCaseSummary,
	Flag,
	Interval,
	RoleVerdict,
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
export { roleLabel } from './role.ts';
export { shortReportId } from './report-id.ts';
