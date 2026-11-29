import {
	roleLabel,
	shortReportId,
	type ArmSummary,
	type CaseSummary,
	type ComparedCaseSummary,
	type FinishedRun,
	type FullPinComparison,
	type FullReport,
	type Interval,
	type LiteReport,
	type PinChange,
	type PinComparison,
	type Progress,
	type Report,
	type RoleVerdict,
	type RunRecord,
	type SettingChange,
	triggerName,
} from '@ascendo/core';

const RATE = { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;
const percent = new Intl.NumberFormat('en-US', RATE);
const signedPercent = new Intl.NumberFormat('en-US', { ...RATE, signDisplay: 'exceptZero' });

// The label column of the detail blocks fits the arms and the unexpected triggers.
const LABEL_WIDTH = 'unexpected'.length;
const RUN_INDENT = '    ';
const DETAIL_INDENT = '        ';

/** One line per finished run; the details wait for the report, where no other run interleaves. */
export function progressLine(run: RunRecord, { finished, total, harness }: Progress) {
	const { length: digits } = String(total);
	const counter = `[${String(finished).padStart(digits)}/${total}]`;
	return `${counter} ${harness} ${run.case} ${run.arm} #${run.attempt}: ${progressVerdict(run)}`;
}

function progressVerdict(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return 'interrupted';
		case 'errored':
			return withReuse(run.reused, 'errored');
		case 'completed':
			return withReuse(run.reused, scoredVerdict(run));
	}
}

function withReuse(reused: FinishedRun['reused'], verdict: string) {
	return reused === 'none' ? verdict : `${verdict}, reused ${reused}`;
}

/** The detail block of each case, then the table of the cases, then in `full` the verdicts, then the cost. */
export function reportLines(report: Report) {
	switch (report.mode) {
		case 'lite':
			return liteReportLines(report);
		case 'full':
			return fullReportLines(report);
	}
}

function liteReportLines(report: LiteReport) {
	const lines = [
		...blockLines(report.cases.map(evalCase => pluginLines(evalCase, report.runs))),
		...liteTableLines(report),
	];
	if (typeof report.pin !== 'undefined') lines.push(...pinLines(report.pin));
	lines.push(costLine(report.cost));
	return lines;
}

/**
 * The verdicts compare the mean scores, so the tables show them rather than the pass rates, which
 * the case blocks give. An arm or a suite without a completed run has no mean.
 */
function liteTableLines({ cases, summary }: LiteReport) {
	const rows = cases.map(({ id, plugin, triggers, flags }) => [
		id,
		rateCell(plugin.summary.mean),
		triggerCell(triggers.expected, plugin.summary.runs),
		flags.join(' '),
	]);
	return [
		...renderTable(
			[
				['case', 'plugin', 'triggers', 'flags'],
				...rows,
				['suite', rateCell(summary.mean), '', ''],
			],
			[false, true, true, false],
		),
		...excludedLines('suite', summary.excluded),
	];
}

/** The case that the plugin helps least comes first. */
function fullReportLines(report: FullReport) {
	const ordered = report.cases.toSorted(({ difference: a }, { difference: b }) =>
		compareDifferences(a, b),
	);
	const lines = [
		...blockLines(ordered.map(evalCase => comparedLines(evalCase, report.runs))),
		...fullTableLines(ordered, report),
		...verdictLines(report.verdicts, 'role'),
	];
	if (typeof report.pin !== 'undefined') lines.push(...pinLines(report.pin));
	lines.push(costLine(report.cost));
	return lines;
}

/** A case without a difference sorts before every case with one. */
function compareDifferences(a: number | undefined, b: number | undefined) {
	if (typeof a === 'undefined') return typeof b === 'undefined' ? 0 : -1;
	return typeof b === 'undefined' ? 1 : a - b;
}

/** Each block ends with a blank line. */
function blockLines(blocks: readonly (readonly string[])[]) {
	const lines: string[] = [];
	for (const block of blocks) lines.push(...block, '');
	return lines;
}

function comparedLines(evalCase: ComparedCaseSummary, runs: readonly RunRecord[]) {
	const { id, baseline } = evalCase;
	return [
		...pluginLines(evalCase, runs),
		...armLines('baseline', baseline.summary, runsOf(runs, id, 'baseline'), []),
	];
}

function pluginLines({ id, plugin, triggers, flags }: CaseSummary, runs: readonly RunRecord[]) {
	const expected = triggers.expected.map(trigger => triggerName(trigger));
	return [
		[id, ...flags].join('  '),
		...armLines('plugin', plugin.summary, runsOf(runs, id, 'plugin'), expected),
		...unexpectedLines(triggers.unexpected, plugin.summary.runs),
	];
}

function unexpectedLines(unexpected: CaseSummary['triggers']['unexpected'], runs: number) {
	if (unexpected.length === 0) return [];

	const fired = unexpected.map(count => `${triggerName(count)} ${count.fired}/${runs}`);
	return [`  ${'unexpected'.padEnd(LABEL_WIDTH)}  ${fired.join(', ')}`];
}

/** An arm whose every run passed and fired its triggers is one line; otherwise runs with the same outcome share a line. */
function armLines(
	arm: RunRecord['arm'],
	summary: ArmSummary,
	runs: readonly RunRecord[],
	expected: readonly string[],
) {
	const lines = [`  ${arm.padEnd(LABEL_WIDTH)}  ${countOf(summary)}`];
	if (runs.every(run => isClean(run, expected))) return lines;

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

function countOf({ runs: completed, finished, passes }: ArmSummary) {
	if (completed === 0) return `no completed run of ${finished}`;

	const passed = `${passes}/${completed} passed`;
	return completed === finished ? passed : `${passed}, ${finished - completed} errored`;
}

function isClean(run: RunRecord, expected: readonly string[]) {
	switch (run.status) {
		case 'interrupted':
		case 'errored':
			return false;
		case 'completed': {
			const silent = silentOf(run.triggers, expected);
			return run.passed && silent.length === 0;
		}
	}
}

/** The outcome of one run, without its attempt, so that runs with the same outcome can merge. */
function runLines(run: RunRecord, expected: readonly string[]) {
	switch (run.status) {
		case 'interrupted':
			return ['interrupted'];
		case 'errored':
			return ['errored', ...run.session.errors.map(error => `session error: ${error}`)];
		case 'completed':
			return [
				scoredVerdict(run),
				...failingGraderLines(run.graders),
				...silentOf(run.triggers, expected).map(name => `${name} did not fire`),
			];
	}
}

function scoredVerdict({ passed, score }: Pick<FinishedRun, 'passed' | 'score'>) {
	return `${passed ? 'passed' : 'failed'} ${score.toFixed(2)}`;
}

/** A judge rationale has one line per vote, so its later lines indent under the grader. */
function failingGraderLines(graders: FinishedRun['graders']) {
	const lines: string[] = [];
	for (const { id, score, rationale } of graders.filter(({ score: graded }) => graded < 1)) {
		const text = (rationale ?? score.toFixed(2))
			.split('\n')
			.map((line, index) => (index === 0 ? `${id}: ${line}` : `  ${line}`));
		lines.push(...text);
	}
	return lines;
}

/** The expected triggers that did not fire in a run. */
function silentOf(triggers: FinishedRun['triggers'], expected: readonly string[]) {
	const fired = new Set(triggers.map(trigger => triggerName(trigger)));
	return expected.filter(name => !fired.has(name));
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

function runsOf(runs: readonly RunRecord[], id: string, arm: RunRecord['arm']) {
	return runs.filter(run => run.case === id && run.arm === arm);
}

function fullTableLines(cases: readonly ComparedCaseSummary[], { summary, baseline }: FullReport) {
	const rows = cases.map(({ id, plugin, baseline: without, difference, triggers, flags }) => [
		id,
		rateCell(plugin.summary.mean),
		rateCell(without.summary.mean),
		deltaCell(difference),
		triggerCell(triggers.expected, plugin.summary.runs),
		flags.join(' '),
	]);
	const suite = [
		'suite',
		rateCell(summary.mean),
		rateCell(baseline.mean),
		suiteDeltaCell(summary.mean, baseline.mean),
		'',
		'',
	];
	return [
		...renderTable(
			[['case', 'plugin', 'baseline', 'Δ', 'triggers', 'flags'], ...rows, suite],
			[false, true, true, true, true, false],
		),
		...excludedLines('suite', summary.excluded),
		...excludedLines('baseline', baseline.excluded),
	];
}

function rateCell(rate: number | undefined) {
	return typeof rate === 'undefined' ? 'n/a' : formatRate(rate);
}

/** Only 0 prints as 0.0% and only 1 prints as 100.0%, so that no rate looks absent or perfect when it is not. */
export function formatRate(rate: number) {
	return percent.format(clampEnds(rate));
}

/** The expected trigger that fired least, out of the completed plugin runs. */
function triggerCell(expected: CaseSummary['triggers']['expected'], runs: number) {
	return expected.length === 0
		? '-'
		: `${Math.min(...expected.map(({ fired }) => fired))}/${runs}`;
}

function suiteDeltaCell(plugin: number | undefined, baseline: number | undefined) {
	return typeof plugin === 'undefined' || typeof baseline === 'undefined'
		? 'n/a'
		: formatDelta(plugin - baseline);
}

function excludedLines(label: string, excluded: readonly string[]) {
	return excluded.length === 0
		? []
		: [`${label} leaves out ${excluded.join(', ')}: no completed run`];
}

/**
 * The arms against the pin, after a blank line. The plugin arm decides the exit code; the baseline
 * arm of `full` shows what an upgrade did without the plugin.
 */
function pinLines(pin: PinComparison | FullPinComparison) {
	const { report, startedAt, changes, changed, plugin } = pin;
	const lines = ['', `Against the pin of ${startedAt} (report ${shortReportId(report)}):`];
	if (changes.length > 0) lines.push(changesLine(changes));
	if (changed.length > 0) lines.push(`leaves out ${changed.join(', ')}: changed since the pin`);
	lines.push(...verdictLines(plugin, 'plugin'));
	if ('baseline' in pin) lines.push(...verdictLines(pin.baseline, 'baseline'));
	return lines;
}

function changesLine(changes: readonly PinChange[]) {
	return `changed since the pin: ${changes.map(change => changeText(change)).join(', ')}`;
}

function changeText(change: PinChange) {
	switch (change.input) {
		case 'harness':
			return `harness ${change.from} → ${change.to}`;
		case 'plugin':
			return `plugin ${change.name}`;
		case 'setting': {
			const { key, from, to } = change;
			return `run.${key} ${settingText(from)} → ${settingText(to)}`;
		}
	}
}

/** An unset setting falls back to the default of the harness. */
function settingText(value: SettingChange['from']) {
	if (value === null) return 'default';
	return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * One row for each role, after a blank line; the note names what keeps a verdict open. `heading`
 * heads the column of the roles.
 */
function verdictLines(verdicts: readonly RoleVerdict[], heading: string) {
	if (verdicts.length === 0) return [];

	const rows = verdicts.map(verdict => [
		roleLabel(verdict.role),
		verdict.verdict,
		deltaCell(verdict.estimate),
		intervalCell(verdict.interval),
		String(verdict.cases),
		noteOf(verdict),
	]);
	return [
		'',
		...renderTable(
			[[heading, 'verdict', 'Δ', '95% CI', 'cases', 'note'], ...rows],
			[false, false, true, true, true, false],
		),
	];
}

function deltaCell(delta: number | undefined) {
	return typeof delta === 'undefined' ? 'n/a' : formatDelta(delta);
}

function intervalCell(interval: Interval | undefined) {
	return typeof interval === 'undefined'
		? 'n/a'
		: `${formatDelta(interval.lower)} to ${formatDelta(interval.upper)}`;
}

function noteOf({ detectable, margin, excluded }: RoleVerdict) {
	const notes: string[] = [];
	if (typeof detectable !== 'undefined') notes.push(detectableNote(detectable, margin));
	if (excluded.length > 0) notes.push(`leaves out ${excluded.join(', ')}`);
	return notes.join('; ');
}

/**
 * The effect is a distance from the null bound `-margin`. A difference of scores lies in [-1, 1],
 * so no difference lies farther than `1 + margin` from the bound, and a test that needs more detects
 * nothing.
 */
function detectableNote(detectable: number, margin: number) {
	return detectable <= 1 + margin
		? `detects ±${percent.format(detectable)} from ${formatDelta(-margin)}`
		: 'detects nothing';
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

function costLine({ agentUsd, judgeUsd, recordingUsd }: Report['cost']) {
	const total = agentUsd + judgeUsd + recordingUsd;
	return `cost $${total.toFixed(4)} (agent $${agentUsd.toFixed(4)}, judges $${judgeUsd.toFixed(4)}, recordings $${recordingUsd.toFixed(4)})`;
}
