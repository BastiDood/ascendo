import {
	summaryIssues,
	conditionLabel,
	type Report,
	type ReportedCase,
	type RunRecord,
} from '@ascendo/reporter';

import { meansOf, type AttemptMeans } from './means.ts';

/** A case with its plugin runs and its baseline. */
export interface CaseRow {
	readonly failed: boolean;
	readonly gap: 'requirement' | 'missing' | null;
	readonly means: AttemptMeans;
	readonly summary: ReportedCase;
	readonly runs: readonly RunRecord[];
	readonly baseline: {
		readonly means: AttemptMeans;
		readonly result: ReportedCase['plugin'];
		readonly runs: readonly RunRecord[];
	};
}

export type CaseData = ReturnType<typeof rowsOf>;
/** Every case of the report with its runs in the order of the report. */
export function rowsOf({ runs, cases }: Report) {
	const byCase = new Map<
		string,
		{
			summary: ReportedCase;
			baseline: RunRecord[];
			plugin: RunRecord[];
			failed: boolean;
			gap: CaseRow['gap'];
		}
	>();

	for (const summary of cases) {
		byCase.set(summary.id, { summary, baseline: [], plugin: [], failed: false, gap: null });
	}

	for (const run of runs) {
		byCase.get(run.case)?.[run.condition].push(run);
	}

	const issues = summaryIssues(cases, id => {
		const row = byCase.get(id);
		return row?.plugin;
	});
	for (const { case: id } of issues.failed) {
		const row = byCase.get(id);
		if (typeof row !== 'undefined') row.failed = true;
	}

	for (const issue of issues.pluginGaps) {
		const row = byCase.get(issue.case);
		if (typeof row !== 'undefined') row.gap = 'grader' in issue ? 'requirement' : 'missing';
	}

	const rows = byCase.values().map<CaseRow>(({ summary, plugin, baseline, failed, gap }) => ({
		failed,
		gap,
		summary,
		means: meansOf(plugin),
		runs: plugin,
		baseline: { result: summary.baseline, means: meansOf(baseline), runs: baseline },
	}));
	return { rows, issues };
}

/** An attempt by its condition and its number, such as `Plugin 2`. */
export function attemptLabel({ condition, attempt }: Pick<RunRecord, 'condition' | 'attempt'>) {
	return `${conditionLabel(condition)} ${attempt}`;
}
