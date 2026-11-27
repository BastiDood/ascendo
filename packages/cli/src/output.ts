import {
	severityOf,
	type ArmSummary,
	type CaseSummary,
	type FinishedRun,
	type Progress,
	type Report,
	type RunRecord,
} from '@ascendo/core';

const RATE = { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;
const percent = new Intl.NumberFormat('en-US', RATE);
const signedPercent = new Intl.NumberFormat('en-US', { ...RATE, signDisplay: 'exceptZero' });

// The label column of the detail blocks fits the arms and the unexpected triggers.
const LABEL_WIDTH = 'unexpected'.length;
const RUN_INDENT = '    ';
const DETAIL_INDENT = '        ';

/** One line per finished run; the details wait for the report, where no other run interleaves. */
export function progressLine(run: RunRecord, { finished, total }: Progress) {
	const { length: digits } = String(total);
	const counter = `[${String(finished).padStart(digits)}/${total}]`;
	return `${counter} ${run.case} ${run.arm} #${run.attempt}: ${progressVerdict(run)}`;
}

function progressVerdict(run: RunRecord) {
	if (run.status === 'interrupted') return 'interrupted';

	const verdict = run.usable ? scoredVerdict(run) : 'not usable';
	return run.reused === 'none' ? verdict : `${verdict}, reused ${run.reused}`;
}

/** The detail block of each case, then the table that compares the arms, then the cost. */
export function reportLines(report: Report) {
	const ordered = report.cases.toSorted(compareCases);
	const lines: string[] = [];
	for (const evalCase of ordered) lines.push(...caseLines(evalCase, report.runs), '');
	lines.push(...tableLines(ordered, report), ...classLines(report), costLine(report.cost));
	return lines;
}

/** The most severe class first; a suite without a baseline has no classes and keeps its order. */
function compareCases({ ablation: a }: CaseSummary, { ablation: b }: CaseSummary) {
	return typeof a === 'undefined' || typeof b === 'undefined'
		? 0
		: severityOf(a.class) - severityOf(b.class);
}

function caseLines({ id, plugin, triggers, ablation }: CaseSummary, runs: readonly RunRecord[]) {
	const expected = triggers.expected.map(({ name }) => name);
	const lines = [
		typeof ablation === 'undefined' ? id : `${id}  ${ablation.class}`,
		...armLines('plugin', plugin.summary, runsOf(runs, id, 'plugin'), expected),
		...unexpectedLines(triggers),
	];
	if (typeof ablation !== 'undefined') {
		lines.push(
			...armLines('baseline', ablation.baseline.summary, runsOf(runs, id, 'baseline'), []),
		);
	}
	return lines;
}

function runsOf(runs: readonly RunRecord[], id: string, arm: RunRecord['arm']) {
	return runs.filter(run => run.case === id && run.arm === arm);
}

/** An arm whose every run passed is one line; otherwise runs with the same outcome share a line. */
function armLines(
	arm: RunRecord['arm'],
	summary: ArmSummary,
	runs: readonly RunRecord[],
	expected: readonly string[],
) {
	const lines = [`  ${arm.padEnd(LABEL_WIDTH)}  ${countOf(summary)}`];
	if (runs.every(run => run.status !== 'interrupted' && run.usable && run.passed)) return lines;

	const outcomes = Map.groupBy(runs, run => runLines(run, expected).join('\n'));
	for (const [outcome, group] of outcomes) {
		const label = formatAttempts(group.map(({ attempt }) => attempt));
		const indented = outcome
			.split('\n')
			.map((line, index) =>
				index === 0 ? `${RUN_INDENT}${label}  ${line}` : `${DETAIL_INDENT}${line}`,
			);
		lines.push(...indented);
	}
	return lines;
}

function countOf({ runs: usable, finished, passes }: ArmSummary) {
	if (usable === 0) return `no usable run of ${finished}`;

	const passed = `${passes}/${usable} passed`;
	return usable === finished ? passed : `${passed}, ${usable} of ${finished} usable`;
}

/** The outcome of one run, without its attempt, so that runs with the same outcome can merge. */
function runLines(run: RunRecord, expected: readonly string[]) {
	if (run.status === 'interrupted') return ['interrupted'];
	if (run.usable) return [scoredVerdict(run), ...failingGraderLines(run)];

	const silent = expected.filter(name => !run.triggers.includes(name));
	return [
		'not usable',
		...run.session.errors.map(error => `session error: ${error}`),
		...silent.map(name => `${name} did not fire`),
	];
}

function scoredVerdict({ passed, score }: Pick<FinishedRun, 'passed' | 'score'>) {
	return `${passed ? 'passed' : 'failed'} ${score.toFixed(2)}`;
}

/** A judge rationale has one line per vote, so its later lines indent under the grader. */
function failingGraderLines({ graders }: FinishedRun) {
	const lines: string[] = [];
	for (const { id, score, rationale } of graders.filter(({ score: graded }) => graded < 1)) {
		const text = (rationale ?? score.toFixed(2))
			.split('\n')
			.map((line, index) => (index === 0 ? `${id}: ${line}` : `  ${line}`));
		lines.push(...text);
	}
	return lines;
}

/** Consecutive attempts collapse into a range, so that `#1-3` stands for three runs with one outcome. */
export function formatAttempts(attempts: readonly number[]) {
	const ranges: [number, number][] = [];
	for (const attempt of attempts) {
		const last = ranges.at(-1);
		if (last?.[1] === attempt - 1) last[1] = attempt;
		else ranges.push([attempt, attempt]);
	}
	return ranges
		.map(([first, last]) => (first === last ? `#${first}` : `#${first}-${last}`))
		.join(', ');
}

function unexpectedLines({ runs, unexpected }: CaseSummary['triggers']) {
	if (unexpected.length === 0) return [];

	const fired = unexpected.map(({ name, fired: count }) => `${name} ${count}/${runs}`);
	return [`  ${'unexpected'.padEnd(LABEL_WIDTH)}  ${fired.join(', ')}`];
}

/**
 * The pass rates decide the class, so the table shows them rather than the mean scores. pass@1 is
 * the pass rate, and an arm or a suite without a usable run has none.
 */
function tableLines(cases: readonly CaseSummary[], { summary, ablation }: Report) {
	const suitePlugin = summary.passAtK.at(0);
	if (typeof ablation === 'undefined') {
		const rows = cases.map(({ id, plugin, triggers }) => [
			id,
			rateCell(plugin.summary.passAtK.at(0)),
			triggerCell(triggers),
		]);
		return [
			...renderTable(
				[['case', 'plugin', 'triggers'], ...rows, ['suite', rateCell(suitePlugin), '']],
				[false, true, true],
			),
			...excludedLines('suite', summary.excluded),
		];
	}

	const rows = cases.map(({ id, plugin, triggers, ablation: caseAblation }) => {
		const withPlugin = plugin.summary.passAtK.at(0);
		const without = caseAblation?.baseline.summary.passAtK.at(0);
		return [
			caseAblation?.class ?? '',
			id,
			rateCell(withPlugin),
			rateCell(without),
			deltaCell(withPlugin, without),
			triggerCell(triggers),
		];
	});
	const suiteBaseline = ablation.baseline.passAtK.at(0);
	const suite = [
		'',
		'suite',
		rateCell(suitePlugin),
		rateCell(suiteBaseline),
		deltaCell(suitePlugin, suiteBaseline),
		'',
	];
	return [
		...renderTable(
			[['class', 'case', 'plugin', 'baseline', 'Δ', 'triggers'], ...rows, suite],
			[false, false, true, true, true, true],
		),
		...excludedLines('suite', summary.excluded),
		...excludedLines('baseline', ablation.baseline.excluded),
	];
}

function rateCell(rate: number | undefined) {
	return typeof rate === 'undefined' ? 'n/a' : formatRate(rate);
}

/** Only 0 prints as 0.0% and only 1 prints as 100.0%, so that no rate looks absent or perfect when it is not. */
export function formatRate(rate: number) {
	return percent.format(clampEnds(rate));
}

function deltaCell(plugin: number | undefined, baseline: number | undefined) {
	return typeof plugin === 'undefined' || typeof baseline === 'undefined'
		? 'n/a'
		: formatDelta(plugin - baseline);
}

/** The difference of two rates, with the same ends as `formatRate` and a sign. */
export function formatDelta(delta: number) {
	return signedPercent.format(Math.sign(delta) * clampEnds(Math.abs(delta)));
}

function clampEnds(rate: number) {
	return isEnd(rate) ? rate : Math.min(Math.max(rate, 0.001), 0.999);
}

function isEnd(rate: number) {
	switch (rate) {
		case 0:
		case 1:
			return true;
		default:
			return false;
	}
}

/** The expected trigger that fired least, because a run counts only when every one fired. */
function triggerCell({ runs, expected }: CaseSummary['triggers']) {
	return expected.length === 0
		? '-'
		: `${Math.min(...expected.map(({ fired }) => fired))}/${runs}`;
}

/** Text columns align left and number columns align right, so that the decimal points line up. */
function renderTable(rows: readonly (readonly string[])[], numeric: readonly boolean[]) {
	const widths = numeric.map((_, column) =>
		Math.max(...rows.map(row => row[column]?.length ?? 0)),
	);
	return rows.map(row =>
		row
			.map((cell, column) => {
				const width = widths[column] ?? 0;
				return numeric[column] === true ? cell.padStart(width) : cell.padEnd(width);
			})
			.join('  ')
			.trimEnd(),
	);
}

function excludedLines(label: string, excluded: readonly string[]) {
	return excluded.length === 0
		? []
		: [`${label} leaves out ${excluded.join(', ')}: no usable run`];
}

function classLines({ ablation }: Report) {
	if (typeof ablation === 'undefined') return [];

	const counts = Object.entries(ablation.classes).filter(([, count]) => count > 0);
	return [`classes: ${counts.map(([name, count]) => `${count} ${name}`).join(', ')}`];
}

function costLine({ agentUsd, judgeUsd, recordingUsd }: Report['cost']) {
	const total = agentUsd + judgeUsd + recordingUsd;
	return `cost $${total.toFixed(4)} (agent $${agentUsd.toFixed(4)}, judges $${judgeUsd.toFixed(4)}, recordings $${recordingUsd.toFixed(4)})`;
}
