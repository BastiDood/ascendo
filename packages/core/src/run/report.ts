import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Writable } from 'type-fest';

import { reportsDirectory } from '#artifacts.ts';
import type { WorkspaceChange } from '#contract/grade.ts';

import type { GradedRun, JudgeSession } from './grade/index.ts';
import type { CostTotals } from './ledger.ts';
import type { Mode } from './mode.ts';
import {
	compareCases,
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

const REPORT_VERSION = 6;

/**
 * The next invocation repeats only what the stop cut off: the session when it had not finished, or
 * only the grade when the session was already stored.
 */
export interface InterruptedRun extends GradedRun {
	readonly status: 'interrupted';
}

/** An errored session is graded and cached like a completed one, but only a completed run counts. */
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
	readonly suite: string;
	readonly started: string;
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
}

export interface FullReport extends ReportBase {
	readonly mode: 'full';
	readonly cases: readonly ComparedCaseSummary[];
	/** The baseline arm of the suite. */
	readonly baseline: SuiteSummary;
	/** One verdict for each role that has a case. */
	readonly verdicts: readonly RoleVerdict[];
}

export type Report = LiteReport | FullReport;

export interface ReportInput {
	readonly suite: string;
	readonly started: string;
	readonly mode: Mode;
	readonly settings: Settings;
	readonly cases: readonly CaseInput[];
	readonly runs: readonly RunRecord[];
	readonly stopped: Stop | undefined;
	readonly cost: CostTotals;
}

export function buildReport({
	suite,
	started,
	mode,
	settings,
	cases,
	runs,
	stopped,
	cost,
}: ReportInput) {
	// The runs come in plan order, arm by arm, and the report groups them by case.
	const sorted = cases.flatMap(({ id }) => runs.filter(({ case: evalCase }) => evalCase === id));
	const finished = sorted.filter(run => run.status !== 'interrupted');
	const summaries = summarizeCases(cases, finished);

	const base: Writable<ReportBase> = {
		version: REPORT_VERSION,
		suite,
		started,
		settings,
		runs: sorted,
		summary: summarizeSuite(
			summaries.map(({ id, plugin }) => ({ id, summary: plugin.summary })),
		),
		cost,
	};
	if (typeof stopped !== 'undefined') base.stopped = stopped;

	switch (mode) {
		case 'lite':
			return { ...base, mode, cases: summaries } satisfies LiteReport;
		case 'full': {
			const compared = compareCases(summaries, finished);
			return {
				...base,
				mode,
				cases: compared,
				baseline: summarizeSuite(
					compared.map(({ id, baseline }) => ({ id, summary: baseline.summary })),
				),
				verdicts: judgeRoles(compared),
			} satisfies FullReport;
		}
	}
}

/** The random suffix keeps two invocations that start in the same second apart. */
export async function writeReport(root: string, started: string, report: Report) {
	const directory = reportsDirectory(root);
	await mkdir(directory, { recursive: true });

	// Windows forbids `:` in file names.
	const file = join(
		directory,
		`${started.replaceAll(':', '')}-${crypto.randomUUID().slice(0, 8)}.json`,
	);
	await writeFile(file, `${JSON.stringify(report, null, '\t')}\n`, { flag: 'wx' });

	return file;
}
