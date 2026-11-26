import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Writable } from 'type-fest';

import { reportsDirectory } from '#artifacts.ts';
import type { WorkspaceChange } from '#contract/grade.ts';

import type { GradedRun, JudgeSession } from './grade/index.ts';
import type { CostTotals } from './ledger.ts';
import {
	ablate,
	summarizeSuite,
	summarizeTasks,
	type GraderOutcome,
	type SuiteAblation,
	type SuiteSummary,
	type TaskInput,
	type TaskSummary,
} from './score/index.ts';
import type { SessionDescription } from './session.ts';
import type { Settings } from './settings.ts';
import type { Stop } from './stop.ts';

const REPORT_VERSION = 4;

/**
 * The next invocation repeats only what the stop cut off: the session when it had not finished, or
 * only the grade when the session was already stored.
 */
export interface InterruptedRun extends GradedRun {
	readonly status: 'interrupted';
}

export interface FinishedRun extends GradedRun {
	/** An errored session is graded and cached like a completed one, but it is never usable. */
	readonly status: 'completed' | 'errored';
	readonly reused: 'none' | 'session' | 'grade';
	/** Counts toward the summaries: completed, and every expected trigger fired. */
	readonly usable: boolean;
	readonly score: number;
	readonly passed: boolean;
	readonly triggers: readonly string[];
	readonly graders: readonly GraderOutcome[];
	readonly changes: readonly WorkspaceChange[];
	readonly session: SessionDescription;
	readonly judgeSessions: readonly JudgeSession[];
	/** The stored attempt, relative to the project root. */
	readonly directory: string;
}

export type RunRecord = InterruptedRun | FinishedRun;

export interface Report {
	readonly version: typeof REPORT_VERSION;
	readonly suite: string;
	readonly started: string;
	readonly settings: Settings;
	readonly stopped?: Stop;
	readonly runs: readonly RunRecord[];
	readonly tasks: readonly TaskSummary[];
	readonly summary: SuiteSummary;
	readonly ablation?: SuiteAblation;
	/** Every session that this invocation ran, also the ones of stopped runs and failed votes. */
	readonly cost: CostTotals;
}

export interface ReportInput {
	readonly suite: string;
	readonly started: string;
	readonly settings: Settings;
	readonly tasks: readonly TaskInput[];
	readonly runs: readonly RunRecord[];
	readonly stopped: Stop | undefined;
	readonly cost: CostTotals;
}

export function buildReport({ suite, started, settings, tasks, runs, stopped, cost }: ReportInput) {
	// The runs come in plan order, arm by arm, and the report groups them by task.
	const sorted = tasks.flatMap(({ id }) => runs.filter(({ task }) => task === id));
	const finished = sorted.filter(run => run.status !== 'interrupted');
	const summaries = summarizeTasks(tasks, finished);

	const report: Writable<Report> = {
		version: REPORT_VERSION,
		suite,
		started,
		settings,
		runs: sorted,
		tasks: summaries,
		summary: summarizeSuite(
			summaries.map(({ id, plugin }) => ({ id, summary: plugin.summary })),
		),
		cost,
	};

	if (typeof stopped !== 'undefined') report.stopped = stopped;
	if (settings.ablation) {
		const { tasks: ablated, suite: baseline } = ablate(summaries, finished);
		report.tasks = ablated;
		report.ablation = baseline;
	}

	return report;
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
