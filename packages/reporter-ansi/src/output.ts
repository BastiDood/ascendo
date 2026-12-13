import type { styleText } from 'node:util';

import {
	conditionLabel,
	disclosureText,
	disclosureWarnings,
	excerptLabel,
	roleTitle,
	shortReportId,
	partLabel,
	pessimizationText,
	pessimizationWarnings,
	staleText,
	type CaseSummary,
	type Warning,
	type ComparedCaseSummary,
	type FinishedRun,
	type PinChange,
	type PinComparison,
	type Mode,
	type Progress,
	type Report,
	type Reuse,
	type RoleVerdict,
	type RunRecord,
	type SettingChange,
	type SizedVerdict,
	type Verdict,
	type WaveStop,
	triggerName,
} from '@ascendo/core';
import { formatChange, formatRate } from '@ascendo/format';
import { fsum, max } from 'd3-array';

type Format = Parameters<typeof styleText>[0];

/** Styles a piece of text; `main.ts` passes `styleText` for stdout, which drops the style when stdout has no colors. */
export type Paint = (format: Format, text: string) => string;

// A report starts in UTC, so that its date does not depend on the time zone of the reader.
const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

const count = new Intl.NumberFormat('en-US');

const GAP = '  ';
const INDENT = '  ';

/** One line per finished run; the details wait for the report, where no other run interleaves. */
export function progressLine(run: RunRecord, { finished, total, harness }: Progress, paint: Paint) {
	const { length: digits } = String(total);
	const counter = paint('dim', `[${String(finished).padStart(digits)}/${total}]`);
	return `${counter} \`${harness}\` \`${run.case}\` ${run.condition} #${run.attempt}: ${progressVerdict(run, paint)}`;
}

function progressVerdict(run: RunRecord, paint: Paint) {
	switch (run.status) {
		case 'interrupted':
			return paint('yellow', 'interrupted');
		case 'errored':
			return withOrigin(run, paint('red', 'errored'), paint);
		case 'completed':
			return withOrigin(run, scoredVerdict(run, paint), paint);
	}
}

/** What the run reuses and whether it is stale. The text follows the verdict of the run. */
function withOrigin(
	{ reused, stale, graders }: Pick<FinishedRun, 'reused' | 'stale' | 'graders'>,
	verdict: string,
	paint: Paint,
) {
	const reuse = reused ? `${verdict}${paint('dim', `, reused ${reuseText(graders)}`)}` : verdict;
	return stale ? `${reuse}${paint('yellow', ', stale')}` : reuse;
}

/** Only a reused session has reused grades. */
function reuseText(graders: FinishedRun['graders']) {
	const reused = graders.filter(({ reused: own }) => own);
	if (reused.length === 0) return 'session';
	return reused.length === graders.length
		? 'session and grades'
		: `session and ${reused.length} of ${graders.length} grades`;
}

function scoredVerdict({ passed, score }: Pick<FinishedRun, 'passed' | 'score'>, paint: Paint) {
	const outcome = passed ? paint('green', 'passed') : paint('red', 'failed');
	return `${outcome} ${formatRate(score)}`;
}

/**
 * The stale runs, then the globs of a subset, then a section for each role, then the runs to check,
 * then the generations, then the pessimized runs, then the comparison with the pin, then the usage.
 */
export function reportLines(report: Report, paint: Paint) {
	const sections: string[][] = [];
	if (report.stale.length > 0) {
		sections.push(
			report.stale.map(runs =>
				paint(
					'yellow',
					`${staleText(runs, report)} Run with \`--refresh all\` to replace them.`,
				),
			),
		);
	}

	if (report.globs.length > 0) {
		const globs = report.globs.map(glob => `\`${glob}\``).join(', ');
		sections.push([paint('yellow', `Only the cases that match ${globs}`)]);
	}

	sections.push(...roleSections(report, paint));

	const checks = checkLines(report, paint);
	if (checks.length > 0) sections.push(checks);

	const generations = generationLines(report, paint);
	if (generations.length > 0) sections.push(generations);

	const pessimized = warnedRunLines('Pessimized Runs', report, pessimizationLines, paint);
	if (pessimized.length > 0) sections.push(pessimized);

	const disclosed = warnedRunLines('Disclosed Runs', report, disclosureLines, paint);
	if (disclosed.length > 0) sections.push(disclosed);

	if (typeof report.pin !== 'undefined') {
		sections.push(pinLines(report.pin, report.confidence, paint));
	}

	const usage = usageLines(report, paint);
	if (usage.length > 0) sections.push(usage);

	// A blank line separates the sections.
	const lines: string[] = [];
	for (const section of sections) {
		if (lines.length > 0) lines.push('');
		lines.push(...section);
	}
	return lines;
}

/** `judgeRoles` gives a verdict for each role that has a case. The verdicts go from the targets to the canaries. */
function roleSections(report: Report, paint: Paint) {
	const { cases, verdicts, confidence } = report;
	return verdicts.map(verdict => {
		const members = cases.filter(({ role }) => role === verdict.role);
		return comparedRoleLines(verdict, wavesText(report, verdict), members, confidence, paint);
	});
}

/**
 * How many runs the waves gave the role and why they stopped. Then the effect that its interval
 * detects at the power and against the target of the waves. A role whose harness stopped before
 * its decision has no runs. A role without an interval detects nothing yet.
 */
function wavesText(
	{ mode, sizing: { target }, power }: Pick<Report, 'mode' | 'sizing' | 'power'>,
	{ waves, detectable }: SizedVerdict,
) {
	const goal = `at ${formatRate(power)} power (target ${formatRate(target)})`;
	const parts =
		typeof waves === 'undefined'
			? []
			: [`${count.format(waves.runs)} runs per case`, ...reasonParts(mode, waves)];
	parts.push(
		typeof detectable === 'undefined' ? goal : `detects ${formatRate(detectable)} ${goal}`,
	);
	return parts.join(' · ');
}

/**
 * The stop reason, then the runs per case that the interval predicts would reach the target, then
 * what lets the role reach it. `lite` stops at the first wave, which a `full` run continues.
 */
function reasonParts(mode: Mode, stop: WaveStop) {
	switch (stop.reason) {
		case 'reached':
			return ['reached'];
		case 'fell-short':
			return typeof stop.needed === 'undefined'
				? ['fell-short']
				: [
						'fell-short',
						`about ${count.format(stop.needed)} runs per case reach the target`,
					];
		case 'max-runs': {
			const needed = `about ${count.format(stop.needed)} runs per case reach the target`;
			return mode === 'lite'
				? ['first wave', needed, 'use `asc run full`']
				: ['max-runs', needed, 'raise `maxRuns`'];
		}
		case 'needs-cases':
			return ['needs-cases', 'consider adding more cases over more runs'];
	}
}

/** The baseline and plugin columns of both tables line up. */
function comparedRoleLines(
	verdict: RoleVerdict,
	waves: string,
	members: readonly ComparedCaseSummary[],
	confidence: number,
	paint: Paint,
) {
	const cases = withoutEmptyColumns({
		header: ['Case', conditionLabel('baseline'), conditionLabel('plugin'), 'Change', 'Note'],
		numeric: [false, true, true, true, false],
		rows: members.map(evalCase => [
			{ text: `\`${evalCase.id}\`` },
			reference(evalCase.baseline.summary.mean),
			{ text: rateText(evalCase.plugin.summary.mean) },
			changeCell(evalCase.difference),
			{ text: noteOf(evalCase) },
		]),
	});
	const verdictTable = withoutEmptyColumns({
		header: [
			'Verdict',
			conditionLabel('baseline'),
			conditionLabel('plugin'),
			`${formatRate(confidence)} Low`,
			'Change',
			`${formatRate(confidence)} High`,
			'Note',
		],
		numeric: [false, true, true, true, true, true, false],
		rows: [
			[
				verdictCell(verdict.verdict),
				reference(verdict.referenceMean),
				{ text: rateText(verdict.subjectMean) },
				{ text: deltaText(verdict.interval?.lower) },
				changeCell(verdict.estimate),
				{ text: deltaText(verdict.interval?.upper) },
				{ text: excludedNote(verdict.excluded) },
			],
		],
	});
	const [caseLines = [], verdictLines = []] = renderAligned([cases, verdictTable], 3, paint);
	return [
		titleLine(roleTitle(verdict.role), verdict, paint),
		paint('dim', waves),
		...caseLines,
		'',
		...verdictLines,
	];
}

/** The flags of a case, then the triggers that fired without being expected. */
function noteOf({ flags, triggers, plugin }: CaseSummary) {
	const notes: string[] = [...flags];
	if (triggers.unexpected.length > 0) {
		const fired = triggers.unexpected.map(
			count => `\`${triggerName(count)}\` ${count.fired}/${plugin.summary.runs}`,
		);
		notes.push(`Unexpected ${fired.join(', ')}`);
	}
	return notes.join(', ');
}

/**
 * The runs that failed or missed an expected trigger together with their failing graders. The
 * baseline condition of a target is meant to fail. Only the baseline runs of a canary count. Runs
 * with the same outcome share an entry, such as `#1-3`.
 */
function checkLines({ cases, runs }: Report, paint: Paint) {
	const entries = cases.flatMap(({ id, role, triggers }) => {
		const expected = triggers.expected.map(trigger => triggerName(trigger));
		const conditions: RunRecord['condition'][] =
			role === 'canary' ? ['baseline', 'plugin'] : ['plugin'];
		return conditions.flatMap(condition => {
			// Only the plugin condition can fire a trigger of the plugin.
			const wanted = condition === 'plugin' ? expected : [];
			const outcomes = new Map<string, { run: RunRecord; attempts: number[] }>();
			for (const run of runs) {
				if (run.case !== id || run.condition !== condition || isClean(run, wanted)) {
					continue;
				}

				const key = outcomeKey(run, wanted);
				const outcome = outcomes.get(key);
				if (typeof outcome === 'undefined') {
					outcomes.set(key, { run, attempts: [run.attempt] });
				} else {
					outcome.attempts.push(run.attempt);
				}
			}
			return outcomes
				.values()
				.map(({ run, attempts }) => ({
					label: `\`${id}\` ${condition} ${formatAttempts(attempts)}`,
					score: scoreCell(run),
					details: detailLines(run, wanted),
				}))
				.toArray();
		});
	});
	return entryLines('Runs to Check', entries, paint);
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

/** The runs with one outcome share a key; the first run of an outcome stands for the others. */
function outcomeKey(run: RunRecord, expected: readonly string[]) {
	const { text } = scoreCell(run);
	return [run.status, text, ...detailLines(run, expected)].join('\n');
}

function scoreCell(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return { text: 'interrupted', format: 'yellow' } satisfies Cell;
		case 'errored':
			return { text: 'errored', format: 'red' } satisfies Cell;
		case 'completed':
			return run.passed
				? { text: formatRate(run.score) }
				: ({ text: formatRate(run.score), format: 'red' } satisfies Cell);
	}
}

/** The failing graders with their rationales, the expected triggers that did not fire, and the session errors. */
function detailLines(run: RunRecord, expected: readonly string[]) {
	switch (run.status) {
		case 'interrupted':
			return [];
		case 'errored':
			return run.session.errors.map(error => `session error: ${error}`);
		case 'completed':
			return [
				...failingGraderLines(run.graders),
				...silentOf(run.triggers, expected).map(name => `\`${name}\`: did not fire`),
			];
	}
}

/** A judge has one line per vote. Its later lines indent under the first. */
function failingGraderLines(graders: FinishedRun['graders']) {
	return graders
		.filter(({ score }) => score < 1)
		.flatMap(outcome => {
			const label = `\`${outcome.id}\`: `;
			const indent = ' '.repeat(label.length);
			return reasonLines(outcome).map((line, index) =>
				index === 0 ? `${label}${line}` : `${indent}${line}`,
			);
		});
}

/** The lines that explain a score: one or more for each vote of a judge, or those of a rationale. */
function reasonLines({ score, rationale, votes }: FinishedRun['graders'][number]) {
	return typeof votes === 'undefined'
		? (rationale ?? formatRate(score)).split('\n')
		: votes.flatMap(({ verdict, rationale }) => `${verdict}: ${rationale}`.split('\n'));
}

/** The expected triggers that did not fire in a run. */
function silentOf(triggers: FinishedRun['triggers'], expected: readonly string[]) {
	const fired = new Set(triggers.map(trigger => triggerName(trigger)));
	return expected.filter(name => !fired.has(name));
}

/**
 * Whether each case reused the stored attempts of each condition, then the observations whose change ran
 * them again. A condition that a stop cut off before its lookup stays blank.
 */
function generationLines({ cases }: Report, paint: Paint) {
	if (cases.length === 0) return [];

	const table = withoutEmptyColumns({
		header: ['Case', conditionLabel('baseline'), conditionLabel('plugin'), 'Changed'],
		numeric: [false, false, false, false],
		rows: cases.map(({ id, generations: { baseline, plugin } }) => {
			const changed = new Set(
				[baseline, plugin].flatMap(generation =>
					generation?.reuse.type === 'changed' ? generation.reuse.excerpts : [],
				),
			);
			return [
				{ text: `\`${id}\`` },
				reuseCell(baseline?.reuse),
				reuseCell(plugin?.reuse),
				{ text: Array.from(changed, excerpt => `\`${excerptLabel(excerpt)}\``).join(', ') },
			];
		}),
	});
	const [lines = []] = renderAligned([table], 0, paint);
	return [paint('bold', 'Generations'), ...lines];
}

function reuseCell(reuse: Reuse | undefined) {
	if (typeof reuse === 'undefined') return { text: '' } satisfies Cell;
	switch (reuse.type) {
		case 'reused':
			return { text: 'reused', format: 'dim' } satisfies Cell;
		case 'new':
		case 'forced':
		case 'changed':
		case 'unreadable':
			return { text: reuse.type, format: 'yellow' } satisfies Cell;
		case 'incomplete':
			return {
				text: `incomplete, ${count.format(reuse.completed)} completed`,
				format: 'yellow',
			} satisfies Cell;
	}
}

/**
 * Each run with warnings of one kind: a plugin that it observed whole, or scripts whose reads it
 * trusted. The warning lines of each session follow the run. The recorded turn of a warning follows
 * it. Each call and each line of an output that caused the warning follows on lines of its own. A
 * call can be long. The runs of a case and a condition with the same warnings share an entry, such as
 * `#1-3`.
 */
function warnedRunLines(
	title: string,
	{ runs }: Report,
	linesOf: (run: FinishedRun, paint: Paint) => Iterable<string>,
	paint: Paint,
) {
	const groups = new Map<string, { run: FinishedRun; details: string[]; attempts: number[] }>();
	for (const run of runs) {
		if (run.status === 'interrupted') continue;

		const details = [...linesOf(run, paint)];
		if (details.length === 0) continue;

		groups
			.getOrInsertComputed([run.case, run.condition, ...details].join('\n'), () => ({
				run,
				details,
				attempts: [],
			}))
			.attempts.push(run.attempt);
	}
	const entries = Array.from(groups.values(), ({ run, details, attempts }) => ({
		label: `\`${run.case}\` ${run.condition} ${formatAttempts(attempts)}`,
		details,
	}));
	return entryLines(title, entries, paint);
}

function* pessimizationLines({ pessimized }: FinishedRun, paint: Paint) {
	for (const warning of pessimizationWarnings(pessimized)) {
		yield paint('yellow', pessimizationText(warning));
		yield* causeLines(warning, paint);
	}
}

function* disclosureLines({ disclosed }: FinishedRun, paint: Paint) {
	for (const warning of disclosureWarnings(disclosed)) {
		yield paint('cyan', disclosureText(warning));
		yield* causeLines(warning, paint);
	}
}

/** The recorded turn of a warning, then each call and each line of an output that caused it. */
function* causeLines({ turn, causes }: Warning, paint: Paint) {
	if (typeof turn !== 'undefined') yield paint('dim', `recorded turn: \`${turn}\``);
	for (const { kind, text } of causes) {
		for (const line of `${kind}: ${text.trimEnd()}`.split('\n')) {
			yield paint('dim', line.trimEnd());
		}
	}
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

/** A titled section with one row for each entry. Its first detail follows the label. The other details indent under it. */
function entryLines(title: string, entries: readonly Entry[], paint: Paint) {
	if (entries.length === 0) return [];

	const labelWidth = max(entries, ({ label }) => label.length) ?? 0;
	const scoreWidth = max(entries, ({ score }) => score?.text.length ?? 0) ?? 0;
	const column = scoreWidth === 0 ? 0 : scoreWidth + GAP.length;
	const indent = ' '.repeat(INDENT.length + labelWidth + GAP.length + column);

	const lines = [paint('bold', title)];
	for (const { label, score, details } of entries) {
		const [first = '', ...rest] = details;
		const cell =
			typeof score === 'undefined' ? '' : `${padCell(score, scoreWidth, true, paint)}${GAP}`;
		lines.push(
			`${INDENT}${label.padEnd(labelWidth)}${GAP}${cell}${first}`.trimEnd(),
			...rest.map(detail => `${indent}${detail}`),
		);
	}
	return lines;
}

/**
 * Both conditions against the pin that `asc pin` set, one section for each role. The plugin rows
 * decide the exit code; the baseline rows show what a change of the harness did without the plugin, once they ran again on it.
 */
function pinLines(
	{ report, startedAt, changes, changed, baseline, plugin }: PinComparison,
	confidence: number,
	paint: Paint,
) {
	const title = `Against Pin \`${shortReportId(report)}\` (${formatDate(startedAt)})`;
	const lines = [
		titleLine(title, plugin[0], paint),
		...listLines([
			{ label: 'Changed:', items: changes.map(change => changeText(change)) },
			{
				label: 'Excluded:',
				items: changed.length === 0 ? [] : [changed.map(id => `\`${id}\``).join(', ')],
			},
		]),
	];

	const tables = plugin.map(subject => {
		const reference = baseline.find(({ role }) => role === subject.role);
		const rows =
			typeof reference === 'undefined'
				? [pinRow(conditionLabel('plugin'), subject)]
				: [
						pinRow(conditionLabel('baseline'), reference),
						pinRow(conditionLabel('plugin'), subject),
					];
		return withoutEmptyColumns({
			header: [
				'Condition',
				'Pinned',
				'Current',
				`${formatRate(confidence)} Low`,
				'Change',
				`${formatRate(confidence)} High`,
				'Verdict',
				'Detectable',
				'Note',
			],
			numeric: [false, true, true, true, true, true, false, true, false],
			rows,
		});
	});

	const rendered = renderAligned(tables, 7, paint);
	for (const [index, { role }] of plugin.entries()) {
		lines.push('', paint('bold', roleTitle(role)));
		const table = rendered[index];
		if (typeof table !== 'undefined') lines.push(...table);
	}
	return lines;
}

interface Listing {
	readonly label: string;
	readonly items: readonly string[];
}

/** A run or a group of runs with one outcome. It carries the lines that explain the outcome. */
interface Entry {
	readonly label: string;
	/** Absent for a section without a score column. */
	readonly score?: Cell;
	readonly details: readonly string[];
}

/** Each listing with an item, its items one per line under the first, and every label padded to the longest. */
function listLines(listings: readonly Listing[]) {
	const present = listings.filter(({ items }) => items.length > 0);
	if (present.length === 0) return [];

	const width = max(present, ({ label }) => label.length) ?? 0;
	return present.flatMap(({ label, items }) =>
		items.map((item, index) => `${INDENT}${(index === 0 ? label : '').padEnd(width)} ${item}`),
	);
}

function changeText(change: PinChange) {
	switch (change.input) {
		case 'versions': {
			const from = change.from.map(version => `\`${version}\``).join(', ');
			const to = change.to.map(version => `\`${version}\``).join(', ');
			return `${change.condition} ${partLabel(change.part)} ${from} -> ${to}`;
		}
		case 'plugin':
			return `plugin \`${change.name}\``;
		case 'setting': {
			const { key, from, to } = change;
			return `\`run.${key}\` ${settingText(from)} -> ${settingText(to)}`;
		}
	}
}

/** An unset setting falls back to the default of the harness. */
function settingText(value: SettingChange['from']) {
	if (value === null) return 'default';
	const text = typeof value === 'string' ? value : JSON.stringify(value);
	return `\`${text}\``;
}

function pinRow(
	condition: string,
	{ referenceMean, subjectMean, interval, estimate, verdict, detectable, excluded }: RoleVerdict,
) {
	return [
		{ text: condition },
		reference(referenceMean),
		{ text: rateText(subjectMean) },
		{ text: deltaText(interval?.lower) },
		changeCell(estimate),
		{ text: deltaText(interval?.upper) },
		verdictCell(verdict),
		{ text: rateText(detectable) },
		{ text: excludedNote(excluded) },
	];
}

type KindTotals = Report['cost']['agent'];

/**
 * The tokens of each kind of session that spent any. Each harness that ran a kind gets one table. The
 * judge votes can run on another harness than the agents and the recordings. The tokens of two
 * harnesses do not add up. Each harness therefore has its own total, when it has more than one row.
 * An unknown cost stays blank. The cost keeps four decimals because tokens are billed per million.
 */
function usageLines({ cost: { agent, judge, recording }, settings }: Report, paint: Paint) {
	const kinds = [
		{ label: 'Agents', harness: settings.run.harness, totals: agent },
		{ label: 'Judges', harness: settings.judge.harness, totals: judge },
		{ label: 'Recordings', harness: settings.run.harness, totals: recording },
	].filter(({ totals }) => hasSpent(totals));

	const facets = [...Map.groupBy(kinds, ({ harness }) => harness)].map(([harness, members]) => {
		const rows = members.map(({ label, totals }) => usageRow(label, totals, false));
		if (members.length > 1) {
			rows.push(usageRow('Total', totalOf(members.map(({ totals }) => totals)), true));
		}

		const table = withoutEmptyColumns({
			header: ['Sessions', 'Input', 'Cache Read', 'Cache Write', 'Output', 'Cost'],
			numeric: [false, true, true, true, true, true],
			rows,
		});
		return { harness, table };
	});

	const rendered = renderAligned(
		facets.map(({ table }) => table),
		6,
		paint,
	);
	const lines: string[] = [];
	for (const [index, { harness }] of facets.entries()) {
		if (lines.length > 0) lines.push('');
		lines.push(`${paint('bold', 'Usage')}${paint('dim', ` · \`${harness}\``)}`);
		const table = rendered[index];
		if (typeof table !== 'undefined') lines.push(...table);
	}
	return lines;
}

function usageRow(label: string, totals: KindTotals, bold: boolean) {
	return [
		label,
		count.format(totals.inputTokens),
		count.format(totals.cacheReadInputTokens),
		count.format(totals.cacheCreationInputTokens),
		count.format(totals.outputTokens),
		costText(totals),
	].map(text => (bold ? ({ text, format: 'bold' } satisfies Cell) : { text }));
}

function costText({ costUsd }: KindTotals) {
	return typeof costUsd === 'undefined' ? '' : `$${costUsd.toFixed(4)}`;
}

function hasSpent({ costUsd, ...tokens }: KindTotals) {
	return (costUsd ?? 0) > 0 || Object.values(tokens).some(value => value > 0);
}

/** A kind without a cost leaves the total cost unknown, so that the total never understates it. */
function totalOf(kinds: readonly KindTotals[]) {
	const tokens = {
		inputTokens: fsum(kinds, ({ inputTokens }) => inputTokens),
		outputTokens: fsum(kinds, ({ outputTokens }) => outputTokens),
		cacheReadInputTokens: fsum(kinds, ({ cacheReadInputTokens }) => cacheReadInputTokens),
		cacheCreationInputTokens: fsum(
			kinds,
			({ cacheCreationInputTokens }) => cacheCreationInputTokens,
		),
	};
	const costs = kinds.reduce<number[]>((known, { costUsd }) => {
		if (typeof costUsd === 'number') known.push(costUsd);
		return known;
	}, []);
	return costs.length === kinds.length ? { ...tokens, costUsd: fsum(costs) } : tokens;
}

/** A title, then the thresholds that decide the verdicts below it. */
function titleLine(title: string, verdict: RoleVerdict | undefined, paint: Paint) {
	const bold = paint('bold', title);
	return typeof verdict === 'undefined'
		? bold
		: `${bold}${paint('dim', ['', ...thresholdsOf(verdict)].join(' · '))}`;
}

/** The low must stay above the floor and above the gain it improves; a non-inferiority test cannot improve. */
function thresholdsOf({ test, margin }: RoleVerdict) {
	const floor = `Floor ${formatChange(-margin)}`;
	switch (test) {
		case 'non-inferiority':
			return [floor];
		case 'superiority':
		case 'non-regression':
			return [floor, `Gain ${formatChange(0)}`];
	}
}

function excludedNote(excluded: readonly string[]) {
	return excluded.length === 0 ? '' : `Excluded ${excluded.map(id => `\`${id}\``).join(', ')}`;
}

export function formatDate(startedAt: string) {
	return date.format(new Date(startedAt));
}

function verdictCell(verdict: Verdict) {
	return { text: verdict, format: verdictFormat(verdict) } satisfies Cell;
}

function verdictFormat(verdict: Verdict) {
	switch (verdict) {
		case 'IMPROVED':
		case 'SUSTAINED':
			return ['green', 'bold'] as const;
		case 'REGRESSED':
			return ['red', 'bold'] as const;
		case 'INCONCLUSIVE':
			return ['yellow', 'bold'] as const;
	}
}

/** The reference side of a comparison recedes, so that the subject and the change stand out. */
function reference(rate: number | undefined) {
	return { text: rateText(rate), format: 'dim' } satisfies Cell;
}

function changeCell(delta: number | undefined) {
	const text = deltaText(delta);
	return typeof delta === 'undefined' || text === formatChange(0)
		? { text }
		: ({ text, format: delta < 0 ? 'red' : 'green' } satisfies Cell);
}

/** An unknown rate stays blank. */
function rateText(rate: number | undefined) {
	return typeof rate === 'undefined' ? '' : formatRate(rate);
}

/** An unknown difference stays blank. */
function deltaText(delta: number | undefined) {
	return typeof delta === 'undefined' ? '' : formatChange(delta);
}

interface Cell {
	readonly text: string;
	/** Absent for plain text. */
	readonly format?: Format;
}

interface Table {
	readonly header: readonly string[];
	/** Number columns align right, so that their digits line up. */
	readonly numeric: readonly boolean[];
	readonly rows: readonly (readonly Cell[])[];
}

/** A column whose every row is empty adds nothing. It goes, header and all. */
function withoutEmptyColumns({ header, numeric, rows }: Table) {
	const kept = header.reduce<number[]>((filled, _, column) => {
		if (rows.some(row => (row[column]?.text ?? '') !== '')) filled.push(column);
		return filled;
	}, []);
	return {
		header: kept.map(column => header[column] ?? ''),
		numeric: kept.map(column => numeric[column] ?? false),
		rows: rows.map(row => kept.map(column => row[column] ?? { text: '' })),
	} satisfies Table;
}

/**
 * The lines of each table. The first `leading` columns are as wide as the widest of all tables so
 * that those columns line up across them. The widths count the text before it is painted.
 */
function renderAligned(tables: readonly Table[], leading: number, paint: Paint) {
	const own = tables.map(table => widthsOf(table));
	const shared = Array.from(
		{ length: leading },
		(_, column) => max(own, widths => widths[column]) ?? 0,
	);
	return tables.map(({ header, numeric, rows }, index) => {
		const widths = (own[index] ?? []).map((width, column) => shared[column] ?? width);
		const heading = header.map(text => ({ text, format: 'dim' }) satisfies Cell);
		return [heading, ...rows].map(row =>
			row
				.map((cell, column) =>
					padCell(cell, widths[column] ?? 0, numeric[column] === true, paint),
				)
				.join(GAP)
				.trimEnd(),
		);
	});
}

function widthsOf({ header, rows }: Table) {
	return header.map(({ length }, column) =>
		Math.max(length, max(rows, row => row[column]?.text.length) ?? 0),
	);
}

/** The padding stays outside the style, so that `trimEnd` removes it from the end of a line. */
function padCell({ text, format }: Cell, width: number, numeric: boolean, paint: Paint) {
	const padding = ' '.repeat(Math.max(0, width - text.length));
	const styled = typeof format === 'undefined' ? text : paint(format, text);
	return numeric ? `${padding}${styled}` : `${styled}${padding}`;
}
