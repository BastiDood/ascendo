import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Writable } from 'type-fest';

import { reportsDirectory } from '#artifacts.ts';
import type { WorkspaceChange } from '#contract/grade.ts';

import { CONDITIONS } from './condition.ts';
import type { GradedRun, JudgeSession } from './grade/index.ts';
import type { CostTotals } from './ledger.ts';
import type { Mode } from './mode.ts';
import {
	casesOf,
	compareFullPin,
	comparePin,
	pluginCasesOf,
	type FullPinComparison,
	type Pin,
	type PinComparison,
	type PinInputs,
	type PlannedInputs,
} from './pin/index.ts';
import type { Role } from './role.ts';
import {
	compareCases,
	compareRoles,
	hypothesisOf,
	judgeRoles,
	summarizeCases,
	summarizeRoles,
	CONFIDENCE,
	type ComparedRoleSummary,
	type RoleSummary,
	type ScoredRun,
	type RoleVerdict,
	type CaseInput,
	type CaseSummary,
	type ComparedCaseSummary,
	FIRST_WAVE,
	POWER,
	TARGET,
	type SizingReason,
} from './score/index.ts';
import type { SessionDescription } from './session.ts';
import type { Settings } from './settings.ts';
import {
	staleRunsOf,
	VersionCollector,
	type HarnessVersions,
	type RunVersions,
	type StaleRuns,
} from './stale.ts';
import type { Stop } from './stop.ts';
import { REPORT_VERSION } from './version.ts';

/**
 * The next invocation repeats only what the stop cut off: the session when it had not finished, or
 * only the grade when the session was already stored.
 */
export interface InterruptedRun extends GradedRun {
	readonly status: 'interrupted';
}

/** An errored session is graded like a completed one, but only a completed run counts, and only a completed session is reused. */
export interface FinishedRun extends GradedRun, ScoredRun {
	/** The session came from the store. */
	readonly reused: boolean;
	/** The harness versions that made the run. */
	readonly versions: RunVersions;
	/** Whether one of `versions` is not the current one. */
	readonly stale: boolean;
	readonly passed: boolean;
	readonly changes: readonly WorkspaceChange[];
	readonly session: SessionDescription;
	readonly judgeSessions: readonly JudgeSession[];
	/** The stored attempt, relative to the project root. */
	readonly directory: string;
}

export type RunRecord = InterruptedRun | FinishedRun;

/** How many runs the waves of a role planned, and why they stopped. */
export interface WaveStop {
	/** The planned runs of each case in each condition, also the ones that errored. */
	readonly runs: number;
	readonly reason: SizingReason;
}

/** A verdict of `full`, with the stop of the waves of its role. */
export interface SizedVerdict extends RoleVerdict {
	/** Absent when the harness stopped before the decision of the role. */
	readonly waves?: WaveStop;
}

/** The rule that sized the waves of `full`. */
export interface Sizing {
	readonly firstWave: number;
	readonly maxRuns: number;
	/** A role stops once it detects an effect of this size with the `power` of the report. */
	readonly target: number;
}

interface ReportBase {
	readonly version: typeof REPORT_VERSION;
	/** The end of the report file name, which `asc pin` takes. */
	readonly id: string;
	readonly suite: string;
	/** The globs that selected the cases; empty when every case of the suite ran. */
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly settings: Settings;
	/** The current harness versions. */
	readonly versions: HarnessVersions;
	/** The conditions with stale runs; empty when the current versions made every run. */
	readonly stale: readonly StaleRuns[];
	/** The confidence of every interval of the report, in either mode. */
	readonly confidence: number;
	/** The power at which every `detectable` of the report is computed, in either mode. */
	readonly power: number;
	readonly stopped?: Stop;
	readonly runs: readonly RunRecord[];
	/** Every session that this invocation ran, also the ones of stopped runs and failed votes. */
	readonly cost: CostTotals;
}

export interface LiteReport extends ReportBase {
	readonly mode: 'lite';
	/** In code unit order of their IDs. */
	readonly cases: readonly CaseSummary[];
	/** The plugin condition of each role that has a case. */
	readonly roles: readonly RoleSummary[];
	/** The plugin condition against the pin; absent without a pin. */
	readonly pin?: PinComparison;
}

export interface FullReport extends ReportBase {
	readonly mode: 'full';
	/** In code unit order of their IDs. */
	readonly cases: readonly ComparedCaseSummary[];
	/** Both conditions of each role that has a case. */
	readonly roles: readonly ComparedRoleSummary[];
	/** One verdict for each role that has a case. */
	readonly verdicts: readonly SizedVerdict[];
	readonly sizing: Sizing;
	/** What a pin of this report compares besides the scores. */
	readonly inputs: PinInputs;
	/** Both conditions against the pin; absent without a pin. */
	readonly pin?: FullPinComparison;
}

export type Report = LiteReport | FullReport;

export interface ReportInput {
	readonly id: string;
	readonly suite: string;
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly mode: Mode;
	readonly settings: Settings;
	readonly versions: HarnessVersions;
	readonly cases: readonly CaseInput[];
	readonly runs: readonly RunRecord[];
	/** How the waves of each role stopped; only a `full` report keeps them. */
	readonly waves: ReadonlyMap<Role, WaveStop>;
	readonly maxRuns: number;
	readonly stopped: Stop | undefined;
	readonly cost: CostTotals;
	/** What the invocation compares with the pin; the runs give the versions. */
	readonly inputs: PlannedInputs;
	/** Absent without a pin. */
	readonly pinned: Pin | undefined;
}

export function buildReport({
	id,
	suite,
	globs,
	startedAt,
	mode,
	settings,
	versions,
	cases,
	runs,
	waves,
	maxRuns,
	stopped,
	cost,
	inputs: shared,
	pinned,
}: ReportInput) {
	// The report lists the runs of each case condition by condition, then attempt by attempt.
	const byCase = Map.groupBy(runs, ({ case: evalCase }) => evalCase);
	const sorted: RunRecord[] = [];
	for (const { id: caseId } of cases) {
		const own = byCase.get(caseId);
		if (typeof own !== 'undefined') sorted.push(...own.sort(byConditionAndAttempt));
	}

	const finished = sorted.filter(run => run.status !== 'interrupted');
	const summaries = summarizeCases(cases, finished);
	const inputs = { ...shared, versions: versionsOf(finished) } satisfies PinInputs;

	const base: Writable<ReportBase> = {
		version: REPORT_VERSION,
		id,
		suite,
		globs,
		startedAt,
		settings,
		versions,
		stale: staleRunsOf(finished, versions),
		confidence: CONFIDENCE,
		power: POWER,
		runs: sorted,
		cost,
	};
	if (typeof stopped !== 'undefined') base.stopped = stopped;

	switch (mode) {
		case 'lite': {
			const lite: Writable<LiteReport> = {
				...base,
				mode,
				cases: summaries,
				roles: summarizeRoles(summaries),
			};
			if (typeof pinned !== 'undefined') {
				lite.pin = comparePin(pinned, inputs, pluginCasesOf(summaries, inputs.definitions));
			}
			return lite;
		}
		case 'full': {
			const compared = compareCases(summaries, finished);
			const full: Writable<FullReport> = {
				...base,
				mode,
				cases: compared,
				roles: compareRoles(compared),
				verdicts: judgeRoles(
					compared.map(({ id, role, plugin, baseline }) => ({
						id,
						role,
						subject: plugin.summary,
						reference: baseline.summary,
					})),
					hypothesisOf,
				).map(verdict => withWaves(verdict, waves)),
				sizing: { firstWave: FIRST_WAVE, maxRuns, target: TARGET },
				inputs,
			};
			if (typeof pinned !== 'undefined') {
				full.pin = compareFullPin(pinned, inputs, casesOf(compared, inputs.definitions));
			}
			return full;
		}
	}
}

/** The harness versions behind the completed runs of each condition, which a pin holds. */
function versionsOf(runs: Iterable<FinishedRun>) {
	const collectors = { baseline: new VersionCollector(), plugin: new VersionCollector() };
	for (const { status, condition, versions } of runs) {
		if (status === 'completed') collectors[condition].add(versions);
	}
	return {
		baseline: collectors.baseline.collect(),
		plugin: collectors.plugin.collect(),
	};
}

function withWaves(verdict: RoleVerdict, waves: ReadonlyMap<Role, WaveStop>) {
	const stop = waves.get(verdict.role);
	return typeof stop === 'undefined'
		? verdict
		: ({ ...verdict, waves: stop } satisfies SizedVerdict);
}

function byConditionAndAttempt(
	{ condition: first, attempt: firstAttempt }: RunRecord,
	{ condition: second, attempt: secondAttempt }: RunRecord,
) {
	const byCondition = CONDITIONS.indexOf(first) - CONDITIONS.indexOf(second);
	return byCondition === 0 ? firstAttempt - secondAttempt : byCondition;
}

/** The ID keeps two invocations that start in the same second apart, and the mode lets `asc pin` skip `lite` reports unread. */
export async function writeReport(root: string, harness: string, report: Report) {
	const directory = join(reportsDirectory(root), harness);
	await mkdir(directory, { recursive: true });

	// Windows forbids `:` in file names.
	const file = join(
		directory,
		`${report.startedAt.replaceAll(':', '')}-${report.mode}-${report.id}.json`,
	);
	await writeFile(file, `${JSON.stringify(report, null, '\t')}\n`, { flag: 'wx' });

	return file;
}
