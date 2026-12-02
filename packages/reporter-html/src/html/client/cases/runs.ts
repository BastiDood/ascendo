import type { CaseSummary, Report, RunRecord } from '@ascendo/core';

import { conditionLabel } from '#html/client/ui/format.ts';

/** A case with its plugin runs, and its baseline in a `full` report. */
export interface CaseRow {
	readonly summary: CaseSummary;
	readonly runs: readonly RunRecord[];
	readonly baseline?: {
		readonly result: CaseSummary['plugin'];
		readonly runs: readonly RunRecord[];
	};
}

/** Every case of the report with its runs, in the order of the report. */
export function rowsOf(report: Report) {
	const byCase = Map.groupBy(report.runs, ({ case: id }) => id);
	switch (report.mode) {
		case 'lite':
			return report.cases.map(
				summary =>
					({
						summary,
						runs: conditionsOf(byCase.get(summary.id) ?? []).get('plugin') ?? [],
					}) satisfies CaseRow,
			);
		case 'full':
			return report.cases.map(summary => {
				const conditions = conditionsOf(byCase.get(summary.id) ?? []);
				return {
					summary,
					runs: conditions.get('plugin') ?? [],
					baseline: { result: summary.baseline, runs: conditions.get('baseline') ?? [] },
				} satisfies CaseRow;
			});
	}
}

/** The runs of a case by their condition. */
function conditionsOf(runs: readonly RunRecord[]) {
	return Map.groupBy(runs, ({ condition }) => condition);
}

/** An attempt by its condition and its number, such as `Plugin 2`. */
export function attemptLabel({ condition, attempt }: Pick<RunRecord, 'condition' | 'attempt'>) {
	return `${conditionLabel(condition)} ${attempt}`;
}
