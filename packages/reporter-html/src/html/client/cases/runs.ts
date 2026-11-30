import {
	triggerName,
	type CaseSummary,
	type ComparedCaseSummary,
	type Report,
	type RunRecord,
} from '@ascendo/core';

/** A case with its runs; only a `full` report compares it with a control. */
export interface CaseRow {
	readonly summary: CaseSummary;
	readonly comparison?: Pick<ComparedCaseSummary, 'baseline' | 'difference'>;
	readonly runs: {
		readonly plugin: readonly RunRecord[];
		readonly baseline: readonly RunRecord[];
	};
	/** The names of the expected triggers, as `triggerName` gives them. */
	readonly expected: readonly string[];
}

/** Every case of the report with its runs, in the order of the report. */
export function rowsOf(report: Report) {
	switch (report.mode) {
		case 'lite':
			return report.cases.map(
				summary =>
					({
						summary,
						runs: { plugin: runsOf(report, summary.id, 'plugin'), baseline: [] },
						expected: expectedOf(summary),
					}) satisfies CaseRow,
			);
		case 'full':
			return report.cases.map(
				summary =>
					({
						summary,
						comparison: summary,
						runs: {
							plugin: runsOf(report, summary.id, 'plugin'),
							baseline: runsOf(report, summary.id, 'baseline'),
						},
						expected: expectedOf(summary),
					}) satisfies CaseRow,
			);
	}
}

/** A trigger without its plugin, which the case already implies. */
export function shortName(name: string) {
	return name.slice(name.indexOf(':') + 1);
}

/** An attempt by its arm and its number, such as `Treatment 2`. */
export function attemptLabel({ arm, attempt }: Pick<RunRecord, 'arm' | 'attempt'>) {
	return `${armLabel(arm)} ${attempt}`;
}

/** The arms as the glossary names them: the plugins are the treatment, and their absence is the control. */
export function armLabel(arm: RunRecord['arm']) {
	return arm === 'plugin' ? 'Treatment' : 'Control';
}

function runsOf({ runs }: Report, id: string, arm: RunRecord['arm']) {
	return runs.filter(run => run.case === id && run.arm === arm);
}

function expectedOf({ triggers }: CaseSummary) {
	return triggers.expected.map(trigger => triggerName(trigger));
}
