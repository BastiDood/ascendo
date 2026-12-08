import type { Report, ReportedCase, RunRecord } from '@ascendo/core';

import { conditionLabel } from '#html/client/ui/format.ts';

/** A case with its plugin runs and its baseline. */
export interface CaseRow {
	readonly summary: ReportedCase;
	readonly runs: readonly RunRecord[];
	readonly baseline: {
		readonly result: ReportedCase['plugin'];
		readonly runs: readonly RunRecord[];
	};
}

/** Every case of the report with its runs, in the order of the report. */
export function rowsOf({ runs, cases }: Report) {
	const byCase = Map.groupBy(runs, ({ case: id }) => id);
	return cases.map<CaseRow>(summary => {
		const conditions = conditionsOf(byCase.get(summary.id) ?? []);
		return {
			summary,
			runs: conditions.get('plugin') ?? [],
			baseline: { result: summary.baseline, runs: conditions.get('baseline') ?? [] },
		};
	});
}

/** The runs of a case by their condition. */
function conditionsOf(runs: readonly RunRecord[]) {
	return Map.groupBy(runs, ({ condition }) => condition);
}

/** An attempt by its condition and its number, such as `Plugin 2`. */
export function attemptLabel({ condition, attempt }: Pick<RunRecord, 'condition' | 'attempt'>) {
	return `${conditionLabel(condition)} ${attempt}`;
}
