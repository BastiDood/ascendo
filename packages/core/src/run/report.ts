import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Writable } from 'type-fest';

import { reportsDirectory } from '#artifacts.ts';
import type { WorkspaceChange } from '#contract/grade.ts';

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
} from './pin/index.ts';
import {
	compareCases,
	hypothesisOf,
	judgeRoles,
	summarizeSuite,
	summarizeCases,
	type ScoredRun,
	type RoleVerdict,
	type SuiteSummary,
	type CaseInput,
	type CaseSummary,
	type ComparedCaseSummary,
} from './score/index.ts';
import type { SessionDescription } from './session.ts';
import type { Settings } from './settings.ts';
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
	readonly reused: 'none' | 'session' | 'grade';
	readonly passed: boolean;
	readonly changes: readonly WorkspaceChange[];
	readonly session: SessionDescription;
	readonly judgeSessions: readonly JudgeSession[];
	/** The stored attempt, relative to the project root. */
	readonly directory: string;
}

export type RunRecord = InterruptedRun | FinishedRun;

interface ReportBase {
	readonly version: typeof REPORT_VERSION;
	/** The end of the report file name, which `asc pin` takes. */
	readonly id: string;
	readonly suite: string;
	readonly startedAt: string;
	readonly settings: Settings;
	readonly stopped?: Stop;
	readonly runs: readonly RunRecord[];
	/** The plugin arm of the suite. */
	readonly summary: SuiteSummary;
	/** Every session that this invocation ran, also the ones of stopped runs and failed votes. */
	readonly cost: CostTotals;
}

export interface LiteReport extends ReportBase {
	readonly mode: 'lite';
	readonly cases: readonly CaseSummary[];
	/** The plugin arm against the pin; absent without a pin. */
	readonly pin?: PinComparison;
}

export interface FullReport extends ReportBase {
	readonly mode: 'full';
	readonly cases: readonly ComparedCaseSummary[];
	/** The baseline arm of the suite. */
	readonly baseline: SuiteSummary;
	/** One verdict for each role that has a case. */
	readonly verdicts: readonly RoleVerdict[];
	/** What a pin of this report compares besides the scores. */
	readonly inputs: PinInputs;
	/** Both arms against the pin; absent without a pin. */
	readonly pin?: FullPinComparison;
}

export type Report = LiteReport | FullReport;

export interface ReportInput {
	readonly id: string;
	readonly suite: string;
	readonly startedAt: string;
	readonly mode: Mode;
	readonly settings: Settings;
	readonly cases: readonly CaseInput[];
	readonly runs: readonly RunRecord[];
	readonly stopped: Stop | undefined;
	readonly cost: CostTotals;
	/** What the invocation compares with the pin. */
	readonly inputs: PinInputs;
	/** Absent without a pin. */
	readonly pinned: Pin | undefined;
}

export function buildReport({
	id,
	suite,
	startedAt,
	mode,
	settings,
	cases,
	runs,
	stopped,
	cost,
	inputs,
	pinned,
}: ReportInput) {
	// The runs come in plan order, arm by arm, and the report groups them by case.
	const sorted = cases.flatMap(({ id }) => runs.filter(({ case: evalCase }) => evalCase === id));
	const finished = sorted.filter(run => run.status !== 'interrupted');
	const summaries = summarizeCases(cases, finished);

	const base: Writable<ReportBase> = {
		version: REPORT_VERSION,
		id,
		suite,
		startedAt,
		settings,
		runs: sorted,
		summary: summarizeSuite(
			summaries.map(({ id, plugin }) => ({ id, summary: plugin.summary })),
		),
		cost,
	};
	if (typeof stopped !== 'undefined') base.stopped = stopped;

	switch (mode) {
		case 'lite': {
			const lite: Writable<LiteReport> = { ...base, mode, cases: summaries };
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
				baseline: summarizeSuite(
					compared.map(({ id, baseline }) => ({ id, summary: baseline.summary })),
				),
				verdicts: judgeRoles(
					compared.map(({ id, role, plugin, baseline }) => ({
						id,
						role,
						subject: plugin.summary,
						reference: baseline.summary,
					})),
					hypothesisOf,
				),
				inputs,
			};
			if (typeof pinned !== 'undefined') {
				full.pin = compareFullPin(pinned, inputs, casesOf(compared, inputs.definitions));
			}
			return full;
		}
	}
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
