import { conditionLabel, type Report, type ReportedCase, type RunRecord } from '@ascendo/reporter';

import { meanCostOf } from './cost.ts';

/** A case with its plugin runs and its baseline. */
export interface CaseRow {
	readonly costs: { readonly from: number | null; readonly to: number | null };
	readonly summary: ReportedCase;
	readonly runs: readonly RunRecord[];
	readonly baseline: {
		readonly result: ReportedCase['plugin'];
		readonly runs: readonly RunRecord[];
	};
}

/** Every case of the report with its runs in the order of the report. */
export function rowsOf({ runs, cases }: Report) {
	const byCase = new Map<
		string,
		{ summary: ReportedCase; baseline: RunRecord[]; plugin: RunRecord[] }
	>();

	for (const summary of cases) byCase.set(summary.id, { summary, baseline: [], plugin: [] });

	for (const run of runs) {
		byCase.get(run.case)?.[run.condition].push(run);
	}

	return byCase.values().map<CaseRow>(({ summary, plugin, baseline }) => ({
		summary,
		costs: { from: meanCostOf(baseline), to: meanCostOf(plugin) },
		runs: plugin,
		baseline: { result: summary.baseline, runs: baseline },
	}));
}

/** An attempt by its condition and its number, such as `Plugin 2`. */
export function attemptLabel({ condition, attempt }: Pick<RunRecord, 'condition' | 'attempt'>) {
	return `${conditionLabel(condition)} ${attempt}`;
}
