import type { CaseSummary, Report, RunRecord } from '@ascendo/core';

import { armLabel } from '#html/client/ui/format.ts';

/** A case with the runs of its treatment, and its control in a `full` report. */
export interface CaseRow {
	readonly summary: CaseSummary;
	readonly runs: readonly RunRecord[];
	readonly control?: {
		readonly arm: CaseSummary['plugin'];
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
						runs: armsOf(byCase.get(summary.id) ?? []).get('plugin') ?? [],
					}) satisfies CaseRow,
			);
		case 'full':
			return report.cases.map(summary => {
				const arms = armsOf(byCase.get(summary.id) ?? []);
				return {
					summary,
					runs: arms.get('plugin') ?? [],
					control: { arm: summary.baseline, runs: arms.get('baseline') ?? [] },
				} satisfies CaseRow;
			});
	}
}

/** The runs of a case by their arm. */
function armsOf(runs: readonly RunRecord[]) {
	return Map.groupBy(runs, ({ arm }) => arm);
}

/** An attempt by its arm and its number, such as `Treatment 2`. */
export function attemptLabel({ arm, attempt }: Pick<RunRecord, 'arm' | 'attempt'>) {
	return `${armLabel(arm)} ${attempt}`;
}
