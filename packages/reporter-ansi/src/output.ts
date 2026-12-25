import { isDeepStrictEqual } from 'node:util';

import {
	formatChange,
	formatCount,
	formatPassCount,
	formatPassRateChange,
	formatRate,
	percentChangeSign,
} from '@ascendo/format';
import {
	absoluteLabel,
	comparisonReason,
	policyLabel,
	absoluteEvidence,
	conditionLabel,
	enforcementFindings,
	disclosureText,
	type ComparisonDecision,
	disclosureWarnings,
	excerptLabel,
	graderComparisons,
	passDrops,
	pluginReadings,
	turnReadings,
	roleTitle,
	shortReportId,
	partLabel,
	pessimizationText,
	pessimizationWarnings,
	staleText,
	type Warning,
	type ComparedCaseSummary,
	type GraderComparison,
	type FinishedRun,
	type PluginReading,
	type TurnCheck,
	type PinChange,
	type PinComparison,
	type Mode,
	type Report,
	type Reuse,
	type RoleVerdict,
	type RunRecord,
	type SettingChange,
	type SizedVerdict,
	type Verdict,
	type WaveStop,
	triggerName,
} from '@ascendo/reporter';
import { fsum, max } from 'd3-array';

import { alignedWidths, GAP, padCell, prepareTable, type Cell, type Paint } from './table.ts';

export type { Paint } from './table.ts';

// A report starts in UTC, so that its date does not depend on the time zone of the reader.
const DATE = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

const INDENT = '  ';
const UNAVAILABLE = '\u229F Unavailable';

/** Show observed pass rate drops before the Role Verdicts so an overall gain cannot hide them. */
export function reportLines(report: Report, paint: Paint) {
	const sections: string[][] = [];
	if (report.stale.length > 0) {
		sections.push([
			paint('yellow', 'Harness Version Mismatches'),
			...report.stale.map(runs =>
				paint(
					'yellow',
					`${staleText(runs, report)} Run with \`--refresh all\` to replace them.`,
				),
			),
		]);
	}

	if (report.globs.length > 0) {
		const globs = report.globs.map(glob => `\`${glob}\``).join(', ');
		sections.push([paint('yellow', `Only the cases that match ${globs}`)]);
	}

	const findings = enforcementFindings(report.cases);
	for (const kind of ['failed', 'unresolved'] as const) {
		const issues = findings[kind];
		if (issues.length === 0) continue;

		const heading =
			kind === 'failed'
				? paint(['bold', 'red'], '⚠ Grader Requirements Failed')
				: paint('yellow', 'Unresolved Evidence');
		sections.push([
			heading,
			...issues.map(issue => {
				if (!('grader' in issue)) return `  \`${issue.case}\`  No completed Plugin Run`;

				const name = `  \`${issue.case}\`  \`${issue.grader}\``;

				if (!('runs' in issue)) {
					const { policy, reason } = issue;
					const note =
						typeof reason === 'undefined' ? '' : ` \u00B7 ${comparisonReason(reason)}`;
					return `${name}  ${policyLabel(policy)}${note}`;
				}

				const { policy, incomplete, unavailable, misses } = issue;
				const gaps = incomplete.filter(attempt => !unavailable.includes(attempt));
				const detail: string[] = [absoluteLabel(policy)];
				if (misses.length > 0) detail.push(`Failed ${formatAttempts(misses)}`);
				if (unavailable.length > 0) {
					detail.push(`${UNAVAILABLE} ${formatAttempts(unavailable)}`);
				}
				if (gaps.length > 0) detail.push(`Incomplete ${formatAttempts(gaps)}`);
				return `${name}  ${detail.join(' \u00B7 ')}`;
			}),
		]);
	}

	const drops = passDrops(report);
	if (drops.length > 0) {
		const lines = drops.map(({ id, reference, from, to, lostMajority }) => {
			const change = `${reference} ${from.passes}/${from.runs} -> Plugin ${to.passes}/${to.runs}`;
			const mark = lostMajority
				? paint(['bold', 'yellow'], '↘ Lost Majority')
				: paint('yellow', '↓');
			return `  \`${id}\`  ${change}  ${mark}`;
		});
		sections.push([paint('bold', 'Pass Rate Drops'), ...lines]);
	}

	sections.push(...roleSections(report, paint));

	const graders = graderLines(report, paint);
	if (graders.length > 0) sections.push(graders);

	const comparisons = comparisonLines(report.cases, paint);
	if (comparisons.length > 0) sections.push(comparisons);

	const requirements = requirementLines(report.cases, paint);
	if (requirements.length > 0) sections.push(requirements);

	const turns = turnLines(report, paint);
	if (turns.length > 0) sections.push(turns);

	const readings = readingLines(report, paint);
	if (readings.length > 0) sections.push(readings);

	const checks = checkLines(report, paint);
	if (checks.length > 0) sections.push(checks);

	const reuse = reuseLines(report, paint);
	if (reuse.length > 0) sections.push(reuse);

	const pessimized = warnedLines(
		'Pessimized Runs and Recordings',
		report,
		pessimizationLines,
		paint,
	);
	if (pessimized.length > 0) sections.push(pessimized);

	const disclosed = warnedLines('Disclosed Runs and Recordings', report, disclosureLines, paint);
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
	return Map.groupBy(cases, ({ role }) => role)
		.entries()
		.map(([role, entries]) => {
			const verdict = verdicts.find(({ role: id }) => id === role);
			return typeof verdict === 'undefined'
				? incompleteRoleLines(role, paint, entries)
				: comparedRoleLines(
						verdict,
						confidence,
						paint,
						waveLines(report, verdict),
						entries,
					);
		})
		.toArray();
}

function incompleteRoleLines(
	role: ComparedCaseSummary['role'],
	paint: Paint,
	entries: Iterable<ComparedCaseSummary>,
) {
	const lines = [paint('yellow', `${roleTitle(role)} - Incomplete. No Verdict is available.`)];
	for (const { id, baseline, plugin } of entries) {
		lines.push(
			`  \`${id}\`  Baseline ${rateText(baseline.summary.mean)}  Plugin ${rateText(plugin.summary.mean)}`,
		);
	}
	return lines;
}

/** The baseline and plugin columns of both tables line up. */
function comparedRoleLines(
	verdict: RoleVerdict,
	confidence: number,
	paint: Paint,
	waves: readonly string[],
	members: readonly ComparedCaseSummary[],
) {
	const baselineLabel = conditionLabel('baseline');
	const pluginLabel = conditionLabel('plugin');
	const level = formatRate(confidence);
	const cases = prepareTable({
		header: ['Case', baselineLabel, pluginLabel, 'Change', 'Note'],
		numeric: [false, true, true, true, false],
		rows: members.map(({ id, baseline, plugin, difference, flags }) => [
			{ text: `\`${id}\`` },
			reference(baseline.summary.mean),
			{ text: rateText(plugin.summary.mean) },
			changeCell(difference),
			{ text: flags.join(', ') },
		]),
	});
	const { lower, upper } = verdict.interval ?? {};
	const verdictTable = prepareTable({
		header: [
			'Verdict',
			baselineLabel,
			pluginLabel,
			`${level} Low`,
			'Change',
			`${level} High`,
			'Note',
		],
		numeric: [false, true, true, true, true, true, false],
		rows: [
			[
				verdictCell(verdict.verdict),
				reference(verdict.referenceMean),
				{ text: rateText(verdict.subjectMean) },
				{ text: deltaText(lower) },
				changeCell(verdict.estimate),
				{ text: deltaText(upper) },
				{ text: excludedNote(verdict.excluded) },
			],
		],
	});
	const widths = alignedWidths(3, [cases.widths, verdictTable.widths]);
	return [
		titleLine(roleTitle(verdict.role), paint, verdict),
		...[...waves, ...recordingLines(verdict, '')].map(paint.bind(null, 'dim')),
		...cases.render(paint, widths),
		'',
		...verdictTable.render(paint, widths),
	];
}

/** Keep machine-readable reasons in the report. Show one action for each stop in the terminal. */
export function waveLines(
	{ mode, sizing: { target }, power }: Pick<Report, 'mode' | 'sizing' | 'power'>,
	{ waves, detectable, recordings }: Pick<SizedVerdict, 'waves' | 'detectable' | 'recordings'>,
) {
	const lines: string[] = [];
	const goal = `Target ${formatRate(target)} at ${formatRate(power)} power`;
	const shared = typeof recordings !== 'undefined' && recordings.largest > 1;
	if (typeof detectable !== 'undefined') {
		const effect = `Estimated Detectable Effect ${formatRate(detectable)}`;
		lines.push(shared ? effect : `${effect} · ${goal}`);
	} else if (!shared && typeof waves !== 'undefined') {
		lines.push(goal);
	}

	if (typeof waves !== 'undefined') {
		if (shared) {
			lines.push(`Wave ${goal} · Planning also checks the spread across individual cases.`);
		}
		lines.push(`${formatCount(waves.runs)} runs per case · ${waveGuidance(mode, waves)}`);
	}

	return lines;
}

function waveGuidance(mode: Mode, stop: WaveStop) {
	switch (stop.reason) {
		case 'reached':
			return 'Target reached.';
		case 'fell-short':
			return typeof stop.needed === 'undefined'
				? 'The planned runs fell short. Add distinct cases.'
				: `The plan fell short. About ${formatCount(stop.needed)} runs per case needed.`;
		case 'max-runs':
			return mode === 'lite'
				? `Use \`asc run full\` for about ${formatCount(stop.needed)} runs per case.`
				: `Raise \`maxRuns\` to about ${formatCount(stop.needed)}.`;
		case 'needs-cases':
			return 'Add cases with independent starts to reach the target.';
	}
}

/** Keep Grader pass rates separate from the mean scores of the Cases. */
function graderLines({ cases, pin }: Report, paint: Paint) {
	const rows: Cell[][] = [];
	for (const entry of cases) {
		for (const {
			id,
			baseline,
			plugin,
			passRateChange,
			pinned,
			effectChange,
		} of graderComparisons(entry, pin)) {
			if (typeof pinned !== 'undefined') {
				rows.push([
					{ text: `\`${entry.id}\`` },
					{ text: `\`${id}\` (Pin)` },
					{ text: graderPassCount(pinned.baseline), format: 'dim' },
					{ text: graderPassCount(pinned.plugin), format: 'dim' },
					changeCell(pinned.passRateChange, formatPassRateChange),
					{ text: '' },
				]);
			}

			rows.push([
				{ text: `\`${entry.id}\`` },
				{ text: `\`${id}\`` },
				{ text: graderPassCount(baseline), format: 'dim' },
				{ text: graderPassCount(plugin) },
				changeCell(passRateChange, formatPassRateChange),
				changeCell(effectChange?.passRateChange, formatPassRateChange),
			]);
		}
	}

	if (rows.length === 0) return [];

	const table = prepareTable({
		header: [
			'Case',
			'Grader',
			conditionLabel('baseline'),
			conditionLabel('plugin'),
			'Plugin Effect',
			'Changes Since Pin',
		],
		numeric: [false, false, true, true, true, true],
		rows,
	});

	const heading = [paint('bold', 'Grader Pass Rates')];
	if (table.header.includes('Plugin Effect')) heading.push('Plugin Effect = Plugin - Baseline');
	if (table.header.includes('Changes Since Pin')) {
		heading.push('Changes Since Pin = current Plugin Effect - pinned Plugin Effect');
	}

	return [...heading, ...table.render(paint)];
}

function graderPassCount(
	sample: GraderComparison['plugin'] | NonNullable<GraderComparison['pinned']>['plugin'],
) {
	const unavailable = sample?.unavailable ?? 0;
	if (typeof sample === 'undefined' || unavailable === 0) return formatPassCount(sample);

	const { passes, runs } = sample;
	const failed = runs - passes - unavailable;
	return `${passes} pass, ${failed} fail, ${unavailable} unavailable (${formatRate(passes / runs)} to ${formatRate((passes + unavailable) / runs)})`;
}

function comparisonLines(cases: Report['cases'], paint: Paint) {
	const rows: Cell[][] = [];
	for (const {
		id,
		enforcement: { comparisons },
	} of cases) {
		if (typeof comparisons === 'undefined') continue;

		for (const comparison of comparisons) {
			const { grader, policy, source, limit, decision } = comparison;

			rows.push([
				{ text: `\`${id}\`` },
				{ text: `\`${grader}\`` },
				{ text: policyLabel(policy) },
				{ text: limit === null ? '-' : `${limit.passes}/${limit.per}` },
				comparisonChange(comparison),
				{ text: decision },
				{ text: comparisonNote(comparison) },
				{ text: `\`${source}\`` },
			]);
		}
	}

	if (rows.length === 0) return [];

	const table = prepareTable({
		header: ['Case', 'Grader', 'Requirement', 'Limit', 'Change', 'Result', 'Reason', 'Source'],
		numeric: [false, false, false, true, true, false, false, false],
		rows,
	});
	return [paint('bold', 'Grader Comparisons'), ...table.render(paint)];
}

function comparisonChange(comparison: ComparisonDecision) {
	if (!('change' in comparison) || typeof comparison.change === 'undefined') return { text: '-' };

	const { lower, upper } = comparison.change;
	return lower === upper
		? changeCell(lower, formatPassRateChange)
		: { text: `[${formatPassRateChange(lower)} to ${formatPassRateChange(upper)}]` };
}

function comparisonNote(comparison: ComparisonDecision) {
	switch (comparison.decision) {
		case 'unresolved':
			return comparisonReason(comparison.reason);
		case 'unattainable':
			return `Maximum ${formatChange(comparison.ceiling)}`;
		case 'passed':
		case 'failed':
		case 'cleared':
			return '';
	}
}

function requirementLines(cases: Report['cases'], paint: Paint) {
	const rows: Cell[][] = [];
	for (const entry of cases) {
		for (const { id, allowances } of graderComparisons(entry)) {
			for (const allowance of allowances) {
				const { decision, policy, source } = allowance;
				const prefix = [
					{ text: `\`${entry.id}\`` },
					{ text: `\`${id}\`` },
					{ text: absoluteLabel(policy) },
				];
				const suffix = [{ text: decision }, { text: `\`${source}\`` }];
				if (decision === 'cleared') {
					rows.push([...prefix, { text: '-' }, { text: '-' }, { text: '-' }, ...suffix]);
					continue;
				}

				const { limit, runs, misses, unavailable, incomplete } = allowance;
				const { lower, upper, threshold } = absoluteEvidence(allowance);
				const range =
					lower === upper ? `${lower}/${runs}` : `${lower}/${runs} to ${upper}/${runs}`;

				const counts = `${runs - misses.length - incomplete.length} pass, ${misses.length} fail, ${unavailable.length} unavailable`;
				const gaps = incomplete.length - unavailable.length;
				const evidence = gaps > 0 ? `${counts}, ${gaps} incomplete` : counts;

				rows.push([
					...prefix,
					{ text: `${threshold}/${limit.per}` },
					{ text: range },
					{ text: evidence },
					...suffix,
				]);
			}
		}
	}

	if (rows.length === 0) return [];

	const table = prepareTable({
		header: [
			'Case',
			'Grader',
			'Plugin Requirement',
			'Limit',
			'Possible Rate',
			'Evidence',
			'Result',
			'Source',
		],
		numeric: [false, false, false, true, true, false, false, false],
		rows,
	});
	return [paint('bold', 'Grader Requirements'), ...table.render(paint)];
}

/** The Triggers and the Turn Assertions of each Turn that has any. A Turn has no score. */
function turnLines({ turns, recordings, pin }: Report, paint: Paint) {
	const byTurn = Map.groupBy(recordings, ({ turn }) => turn);
	const lines: string[] = [];
	for (const turn of turns) {
		const readings = turnReadings(turn, pin);
		const checked = byTurn.get(turn.id)?.filter(({ checks }) => checks.length > 0) ?? [];
		if (readings.length + checked.length === 0) continue;

		lines.push(`  ${paint('bold', `\`${turn.id}\``)} · Cases ${turn.cases.length}`);
		for (const { source, runs, triggers } of readings) {
			lines.push(`  ${source} · ${paint('dim', `Recordings ${runs}`)}`);
			for (const trigger of triggers) lines.push(triggerLine(trigger, runs, paint));
		}

		for (const { condition, checks, blocked } of checked) {
			lines.push(`  ${conditionLabel(condition)} Assertions`);
			for (const check of checks) lines.push(...assertionLines(check, paint));

			if (blocked.length > 0) {
				const ids = blocked.map(id => `\`${id}\``).join(', ');
				lines.push(paint('red', `    Skipped in ${conditionLabel(condition)}: ${ids}`));
			}
		}
	}

	if (lines.length > 0) lines.unshift(paint('bold', 'Turns'));
	return lines;
}

function* assertionLines({ id, result, rationale = '', votes = [] }: TurnCheck, paint: Paint) {
	yield `    ${assertionStatus(result, paint)}  \`${id}\`  ${rationale}`.trimEnd();
	for (const { verdict, rationale } of votes) yield `      ${verdict}  ${rationale}`;
}

function assertionStatus(result: TurnCheck['result'], paint: Paint) {
	switch (result) {
		case 'PASS':
			return paint('green', result);
		case 'FAIL':
		case 'ERROR':
			return paint('red', result);
		case 'UNAVAILABLE':
			return paint('dim', UNAVAILABLE);
	}
}

/** Group readings by Case so long names do not widen every row. */
function readingLines({ cases, pin }: Report, paint: Paint) {
	const lines: string[] = [];
	for (const entry of cases) {
		const readings = pluginReadings(entry, pin);
		if (readings.length === 0) continue;
		lines.push(paint('bold', `\`${entry.id}\``));
		for (const { source, runs, finished, errors, triggers } of readings) {
			const counts = finished === 0 ? 'No finished runs' : `Errors ${errors}/${finished}`;
			lines.push(`  ${source} · ${paint(errors > 0 ? 'red' : 'dim', counts)}`);
			for (const trigger of triggers) {
				const { firedMean, skippedMean } = trigger;
				lines.push(
					triggerLine(trigger, runs, paint),
					`    Mean When Fired ${rateText(firedMean, '-')} · Mean When Skipped ${rateText(skippedMean, '-')}`,
				);
			}
		}
	}

	if (lines.length > 0) lines.unshift(paint('bold', 'Plugin Runs'));
	return lines;
}

function triggerLine(
	{ unexpected, fired, label }: PluginReading['triggers'][number],
	samples: number,
	paint: Paint,
) {
	const suffix = unexpected ? paint('yellow', ' (Unexpected)') : '';
	const count = samples === 0 ? '-' : `${fired}/${samples}`;
	return `    \`${label}\`${suffix} · Fired ${count}`;
}

/**
 * The Runs that failed, exceeded a failure limit, or missed an expected Trigger together with their failing graders. The
 * baseline condition of a target is meant to fail. Only the baseline runs of a canary count. Runs
 * with the same outcome share an entry, such as `#1-3`.
 */
function checkLines({ cases, runs }: Report, paint: Paint) {
	const byCase = Map.groupBy(runs, ({ case: id }) => id);
	const entries: Entry[] = [];
	for (const { id, role, triggers, enforcement } of cases) {
		const caseRuns = byCase.get(id);
		if (typeof caseRuns === 'undefined') continue;

		const flagged = new Set(enforcement.failed.values().flatMap(({ misses }) => misses));
		const expected = triggers.expected.map(trigger => triggerName(trigger));
		for (const condition of ['baseline', 'plugin'] as const) {
			// Only the plugin condition can fire a trigger of the plugin.
			const wanted = condition === 'plugin' ? expected : [];
			const outcomes = new Map<string, { run: RunRecord; attempts: number[] }>();
			for (const run of caseRuns) {
				if (run.condition !== condition) continue;

				const unavailable =
					run.status !== 'interrupted' &&
					run.graders.some(outcome => outcome.kind === 'check' && outcome.value === null);
				if (role === 'target' && condition === 'baseline' && !unavailable) continue;

				const blocked = condition === 'plugin' && flagged.has(run.attempt);
				if (!unavailable && !blocked && isClean(run, wanted)) continue;

				const key = outcomeKey(run, wanted);
				const { attempts } = outcomes.getOrInsertComputed(key, () => ({
					run,
					attempts: [],
				}));
				attempts.push(run.attempt);
			}

			for (const { run, attempts } of outcomes.values()) {
				entries.push({
					label: `\`${id}\` ${condition} ${formatAttempts(attempts)}`,
					score: scoreCell(run),
					details: detailLines(run, wanted),
				});
			}
		}
	}

	return entryLines('Runs to Check', paint, entries);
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
			return { text: 'Interrupted', format: 'yellow' } satisfies Cell;
		case 'errored':
			return { text: 'Errored', format: 'red' } satisfies Cell;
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
			return [
				...run.session.errors.map(error => `Session Error: ${error}`),
				...failingGraderLines(run.graders),
			];
		case 'completed':
			return [
				...failingGraderLines(run.graders),
				...silentOf(run.triggers, expected).map(name => `\`${name}\`: Did Not Fire`),
			];
	}
}

/** A judge has one line per vote. Its later lines indent under the first. */
function failingGraderLines(graders: FinishedRun['graders']) {
	return graders
		.filter(({ score }) => score < 1)
		.flatMap(outcome => {
			const status =
				outcome.kind === 'check' && outcome.value === null
					? UNAVAILABLE
					: formatRate(outcome.score);
			const label = `\`${outcome.id}\` ${status}  `;
			const indent = ' '.repeat(label.length);
			return reasonLines(outcome).map((line, index) =>
				index === 0 ? `${label}${line}`.trimEnd() : `${indent}${line}`,
			);
		});
}

/** The lines that explain a score: one or more for each vote of a judge, or those of a rationale. */
function reasonLines(outcome: FinishedRun['graders'][number]) {
	switch (outcome.kind) {
		case 'check':
			return outcome.rationale?.split('\n') ?? [''];
		case 'judge':
			return outcome.votes.flatMap(({ verdict, rationale }) =>
				`${verdict}: ${rationale}`.split('\n'),
			);
	}
}

/** The expected triggers that did not fire in a run. */
function silentOf(triggers: FinishedRun['triggers'], expected: readonly string[]) {
	const fired = new Set(triggers.values().map(trigger => triggerName(trigger)));
	return expected.filter(name => !fired.has(name));
}

/**
 * Whether each case reused the stored sessions of each condition. The dependencies whose change ran
 * them again follow. A condition that a stop cut off before its lookup stays blank.
 */
function reuseLines({ cases }: Report, paint: Paint) {
	if (cases.length === 0) return [];

	const table = prepareTable({
		header: ['Case', conditionLabel('baseline'), conditionLabel('plugin'), 'Changed'],
		numeric: [false, false, false, false],
		rows: cases.map(({ id, reuse: { baseline, plugin } }) => {
			const changed = new Set<string>();
			for (const reuse of [baseline, plugin]) {
				if (reuse?.type !== 'changed') continue;
				for (const excerpt of reuse.excerpts) changed.add(excerpt);
			}

			return [
				{ text: `\`${id}\`` },
				reuseCell(baseline),
				reuseCell(plugin),
				{
					text: changed
						.values()
						.map(excerpt => `\`${excerptLabel(excerpt)}\``)
						.toArray()
						.join(', '),
				},
			];
		}),
	});
	return [paint('bold', 'Session Reuse'), ...table.render(paint)];
}

function reuseCell(reuse: Reuse | undefined) {
	if (typeof reuse === 'undefined') return { text: '' } satisfies Cell;
	switch (reuse.type) {
		case 'reused':
			return { text: 'Reused', format: 'dim' } satisfies Cell;
		case 'new':
			return { text: 'New', format: 'yellow' } satisfies Cell;
		case 'forced':
			return { text: 'Forced', format: 'yellow' } satisfies Cell;
		case 'changed':
			return { text: 'Changed', format: 'yellow' } satisfies Cell;
		case 'unreadable':
			return { text: 'Unreadable', format: 'yellow' } satisfies Cell;
		case 'unscored':
			return { text: 'Unscored', format: 'yellow' } satisfies Cell;
		case 'errored':
			return { text: 'Errored', format: 'yellow' } satisfies Cell;
	}
}

/**
 * Each recording and each run with warnings of one kind: a plugin that its session observed whole, or
 * scripts whose reads it trusted. The warning lines of the session follow it. Each call and each line
 * of an output that caused the warning follows on lines of its own. A call can be long. The runs of a
 * case and a condition with the same warnings share an entry, such as `#1-3`.
 */
function warnedLines(
	title: string,
	{ runs, recordings }: Report,
	linesOf: (session: WarnedSession, paint: Paint) => IteratorObject<string>,
	paint: Paint,
) {
	const entries: Entry[] = [];
	for (const recording of recordings) {
		const details = linesOf(recording, paint).toArray();
		if (details.length === 0) continue;

		const { turn, condition } = recording;
		entries.push({ label: `\`${turn}\` ${conditionLabel(condition)} Recording`, details });
	}

	const groups = new Map<string, { run: FinishedRun; details: string[]; attempts: number[] }>();
	for (const run of runs) {
		if (run.status === 'interrupted') continue;

		const details = linesOf(run, paint).toArray();
		if (details.length === 0) continue;

		groups
			.getOrInsertComputed([run.case, run.condition, ...details].join('\n'), () => ({
				run,
				details,
				attempts: [],
			}))
			.attempts.push(run.attempt);
	}

	for (const { run, details, attempts } of groups.values()) {
		entries.push({
			label: `\`${run.case}\` ${conditionLabel(run.condition)} ${formatAttempts(attempts)}`,
			details,
		});
	}
	return entryLines(title, paint, entries);
}

/** Consecutive attempts collapse into a range, so that `#1-3` stands for three runs with one outcome. */
export function formatAttempts(attempts: Iterable<number>) {
	const ranges: { first: number; last: number }[] = [];
	for (const attempt of attempts) {
		const range = ranges.at(-1);
		if (range?.last === attempt - 1) range.last = attempt;
		else ranges.push({ first: attempt, last: attempt });
	}

	return ranges
		.map(({ first, last }) => (first === last ? `#${first}` : `#${first}-${last}`))
		.join(' ');
}

/** A titled section with one row for each entry. Its first detail follows the label. The other details indent under it. */
function entryLines(title: string, paint: Paint, entries: readonly Entry[]) {
	if (entries.length === 0) return [];

	const labelWidth = max(entries, ({ label }) => label.length) ?? 0;
	const scoreWidth = max(entries, ({ score }) => score?.text.length ?? 0) ?? 0;
	const column = scoreWidth === 0 ? 0 : scoreWidth + GAP.length;
	const indent = ' '.repeat(INDENT.length + labelWidth + GAP.length + column);

	const lines = [paint('bold', title)];
	for (const {
		label,
		score,
		details: [first = '', ...rest],
	} of entries) {
		const cell =
			typeof score === 'undefined' ? '' : `${padCell(score, scoreWidth, true, paint)}${GAP}`;
		lines.push(
			`${INDENT}${label.padEnd(labelWidth)}${GAP}${cell}${first}`.trimEnd(),
			...rest.map(detail => `${indent}${detail}`),
		);
	}
	return lines;
}

function* pessimizationLines({ pessimized }: WarnedSession, paint: Paint) {
	for (const warning of pessimizationWarnings(pessimized)) {
		yield paint('yellow', pessimizationText(warning));
		yield* causeLines(warning, paint);
	}
}

function* disclosureLines({ disclosed }: WarnedSession, paint: Paint) {
	for (const warning of disclosureWarnings(disclosed)) {
		yield paint('cyan', disclosureText(warning));
		yield* causeLines(warning, paint);
	}
}

/** Each call and each line of an output that caused it. */
function* causeLines({ causes }: Warning, paint: Paint) {
	for (const { kind, text } of causes) {
		for (const line of `${kind === 'call' ? 'Call' : 'Output'}: ${text.trimEnd()}`.split(
			'\n',
		)) {
			yield paint('dim', line.trimEnd());
		}
	}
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
	const [first] = plugin;
	const title = `Against Pin \`${shortReportId(report)}\` (${formatDate(startedAt)})`;
	const lines = [
		titleLine(title, paint, first),
		...listLines([
			{ label: 'Changed:', items: changes.map(change => changeText(change)) },
			{
				label: 'Excluded:',
				items: changed.length === 0 ? [] : [changed.map(id => `\`${id}\``).join(', ')],
			},
		]),
	];

	const level = formatRate(confidence);
	const comparisons = plugin.map(subject => {
		const reference = baseline.find(({ role }) => role === subject.role);
		const rows =
			typeof reference === 'undefined'
				? [pinRow(conditionLabel('plugin'), subject)]
				: [
						pinRow(conditionLabel('baseline'), reference),
						pinRow(conditionLabel('plugin'), subject),
					];
		const table = prepareTable({
			header: [
				'Condition',
				'Pinned',
				'Current',
				`${level} Low`,
				'Change',
				`${level} High`,
				'Verdict',
				'Detectable',
				'Note',
			],
			numeric: [false, true, true, true, true, true, false, true, false],
			rows,
		});
		return { subject, reference, table };
	});

	const widths = alignedWidths(
		7,
		comparisons.values().map(({ table }) => table.widths),
	);
	for (const { subject, reference, table } of comparisons) {
		lines.push('', paint('bold', roleTitle(subject.role)), ...table.render(paint, widths));

		let label = 'Plugin · ';
		if (typeof reference !== 'undefined') {
			if (
				reference.cases === subject.cases &&
				isDeepStrictEqual(reference.recordings, subject.recordings)
			) {
				label = '';
			} else {
				lines.push(
					...recordingLines(reference, 'Baseline · ').map(paint.bind(null, 'dim')),
				);
			}
		}
		lines.push(...recordingLines(subject, label).map(paint.bind(null, 'dim')));
	}
	return lines;
}

export function formatDate(startedAt: string) {
	return DATE.format(new Date(startedAt));
}

/** A title, then the thresholds that decide the verdicts below it. */
function titleLine(title: string, paint: Paint, verdict?: RoleVerdict) {
	const bold = paint('bold', title);
	return typeof verdict === 'undefined'
		? bold
		: `${bold}${paint('dim', ['', ...thresholdsOf(verdict)].join(' · '))}`;
}

/** A Pin comparison needs a positive lower bound for an IMPROVED Verdict. */
function thresholdsOf({ test, margin }: RoleVerdict) {
	const floor = `Floor ${formatChange(-margin)}`;

	switch (test) {
		case 'non-inferiority':
		case 'superiority':
			return [floor];
		case 'non-regression':
			return [floor, `IMPROVED when Low > ${formatChange(0)}`];
	}
}

/** Each listing with an item, its items one per line under the first, and every label padded to the longest. */
function listLines(listings: readonly Listing[]) {
	const present = listings.filter(({ items }) => items.length > 0);
	if (present.length === 0) return [];

	const width = max(present, ({ label }) => label.length) ?? 0;
	return present.flatMap(({ label, items }) =>
		items.map((item, index) => {
			const heading = index === 0 ? label : '';
			return `${INDENT}${heading.padEnd(width)} ${item}`;
		}),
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
	if (typeof value === 'undefined') return 'default';

	const text = typeof value === 'string' ? value : JSON.stringify(value);
	return `\`${text}\``;
}

function pinRow(
	condition: string,
	{ referenceMean, subjectMean, interval, estimate, verdict, detectable, excluded }: RoleVerdict,
) {
	const { lower, upper } = interval ?? {};
	return [
		{ text: condition },
		reference(referenceMean),
		{ text: rateText(subjectMean) },
		{ text: deltaText(lower) },
		changeCell(estimate),
		{ text: deltaText(upper) },
		verdictCell(verdict),
		{ text: rateText(detectable) },
		{ text: excludedNote(excluded) },
	];
}

/** The reference side of a comparison recedes, so that the subject and the change stand out. */
function reference(rate: number | undefined) {
	return { text: rateText(rate), format: 'dim' } satisfies Cell;
}

/** An unknown rate stays blank. */
function rateText(rate: number | undefined, absent = '') {
	return typeof rate === 'undefined' ? absent : formatRate(rate);
}

function changeCell(delta: number | undefined, format = deltaText) {
	const text = format(delta);

	if (typeof delta === 'undefined') return { text };

	const badge = `[${text}]`;
	const sign = percentChangeSign(delta);
	return sign === 0
		? { text: badge }
		: ({ text: badge, format: sign < 0 ? 'red' : 'green' } satisfies Cell);
}

/** An unknown difference stays blank. */
function deltaText(delta: number | undefined) {
	return typeof delta === 'undefined' ? '' : formatChange(delta);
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

function excludedNote(excluded: readonly string[]) {
	return excluded.length === 0 ? '' : `Excluded ${excluded.map(id => `\`${id}\``).join(', ')}`;
}

/** Only Cases that continue a Turn contribute to this count. */
function recordingLines({ recordings, cases: total, test }: RoleVerdict, label: string) {
	if (typeof recordings === 'undefined') return [];

	const { roots, cases, largest } = recordings;
	const lines = [`${label}Root Recordings ${roots} per condition · Continued Cases ${cases}`];
	if (largest === 1) return lines;
	lines.push(
		`  Distinct Starts ${total - cases + roots}`,
		`  Largest group: ${largest} of ${total} Cases share a common ancestor Turn.`,
	);

	if (largest === total) {
		lines.push(
			test === 'non-regression'
				? '  One shared start. Independent starts must have matching cases in the pin.'
				: '  One shared start. More runs reuse the same opening. Add independent starts.',
		);
	}

	return lines;
}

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

	const facets = Map.groupBy(kinds, ({ harness }) => harness)
		.entries()
		.toArray()
		.map(([harness, members]) => {
			const rows = members.map(({ label, totals }) => usageRow(label, totals, false));
			if (members.length > 1) {
				rows.push(usageRow('Total', totalOf(members.map(({ totals }) => totals)), true));
			}

			const table = prepareTable({
				header: ['Sessions', 'Input', 'Cache Read', 'Cache Write', 'Output', 'Cost'],
				numeric: [false, true, true, true, true, true],
				rows,
			});
			return { harness, table };
		});

	const widths = alignedWidths(
		6,
		facets.values().map(({ table }) => table.widths),
	);
	const lines: string[] = [];
	for (const { harness, table } of facets) {
		if (lines.length > 0) lines.push('');
		lines.push(
			`${paint('bold', 'Usage')}${paint('dim', ` · \`${harness}\``)}`,
			...table.render(paint, widths),
		);
	}
	return lines;
}

function hasSpent({ costUsd, ...tokens }: KindTotals) {
	return (
		(typeof costUsd !== 'undefined' && costUsd > 0) ||
		Object.values(tokens).some(value => value > 0)
	);
}

function usageRow(label: string, totals: KindTotals, bold: boolean) {
	return [
		label,
		formatCount(totals.inputTokens),
		formatCount(totals.cacheReadInputTokens),
		formatCount(totals.cacheCreationInputTokens),
		formatCount(totals.outputTokens),
		costText(totals),
	].map(text => (bold ? ({ text, format: 'bold' } satisfies Cell) : { text }));
}

function costText({ costUsd }: KindTotals) {
	return typeof costUsd === 'undefined' ? '' : `$${costUsd.toFixed(4)}`;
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

type WarnedSession = Pick<FinishedRun, 'pessimized' | 'disclosed'>;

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

type KindTotals = Report['cost']['agent'];
