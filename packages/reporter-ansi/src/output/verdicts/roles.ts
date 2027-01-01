import { formatCount, formatRate, formatMeanScore } from '@ascendo/format';
import {
	conditionLabel,
	progressOf,
	ROLES,
	roleTitle,
	type ComparedCaseSummary,
	type Report,
	type Role,
	type RoleVerdict,
	type VerdictLimits,
} from '@ascendo/reporter';

import { changeCell } from '#output/cells.ts';
import { alignedWidths, prepareTable, type Paint } from '#output/table.ts';

import { measuredCells, titleLine, verdictCell } from './cells.ts';

/** The scores of each Role from the Targets to the Canaries. Its Verdict follows when the report has one. */
export function* roleSections(report: Report, paint: Paint) {
	const { cases, verdicts } = report;
	const byRole = Map.groupBy(cases, ({ role }) => role);
	for (const role of ROLES) {
		const members = byRole.get(role);
		if (typeof members === 'undefined') continue;

		const verdict = verdicts.find(({ role: own }) => own === role);
		yield comparedRoleLines(report, paint, members, { role, verdict });
	}
}

interface JudgedRole {
	readonly role: Role;
	readonly verdict: RoleVerdict | undefined;
}

/** The baseline and plugin columns of both tables line up. */
function comparedRoleLines(
	report: Report,
	paint: Paint,
	members: readonly ComparedCaseSummary[],
	{ role, verdict }: JudgedRole,
) {
	const baselineLabel = conditionLabel('baseline');
	const pluginLabel = conditionLabel('plugin');
	const level = formatRate(report.confidence);
	const cases = prepareTable({
		header: ['Case', baselineLabel, pluginLabel, 'Change', 'Note'],
		numeric: [false, true, true, true, false],
		rows: members.map(({ id, baseline, plugin, difference, flags }) => [
			{ text: `\`${id}\`` },
			{ text: formatMeanScore(baseline.summary), format: 'dim' as const },
			{ text: formatMeanScore(plugin.summary) },
			changeCell(difference),
			{ text: flags.length > 0 ? 'Saturated' : '' },
		]),
	});
	const title = titleLine(roleTitle(role), paint, verdict);

	if (typeof verdict === 'undefined') {
		return [title, ...cases.render(paint, alignedWidths(3, [cases.widths]))];
	}

	const note = verdict.withinMargin === true ? 'The loss is below the margin' : '';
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
		rows: [[verdictCell(verdict.verdict), ...measuredCells(verdict), { text: note }]],
	});
	const widths = alignedWidths(3, [cases.widths, verdictTable.widths]);
	return [
		title,
		paint('dim', attemptLine(report, verdict)),
		...cases.render(paint, widths),
		'',
		...verdictTable.render(paint, widths),
	];
}

/** How many Attempts the Verdict used. An open one names what would help. */
export function attemptLine(
	report: VerdictLimits,
	verdict: Pick<
		RoleVerdict,
		'verdict' | 'attempts' | 'test' | 'interrupted' | 'insufficientCases'
	>,
) {
	const { attempts } = verdict;
	const used = `${formatCount(attempts)} ${attempts === 1 ? 'Attempt' : 'Attempts'} per Case`;

	switch (progressOf(report, verdict)) {
		case 'decided':
			return used;
		case 'stopped':
			return `${used} \u00B7 The Evidence is incomplete.`;
		case 'lite':
			return `${used} \u00B7 Use \`asc run full\` or add Root Cases.`;
		case 'full':
			return `${used} \u00B7 The Run limit was reached. Add Root Cases or raise \`maxRuns\`.`;
		case 'cases':
			return `${used} \u00B7 Even a perfect Plugin falls short at this limit. Add Root Cases or raise \`maxRuns\`.`;
	}
}

/** The Targets that the Plugin cannot improve and what to do with them. */
export function saturatedLines(cases: Iterable<ComparedCaseSummary>, paint: Paint) {
	const lines: string[] = [];
	for (const { id, flags, baseline, plugin } of cases) {
		if (flags.length === 0) continue;

		const { passes: without, runs: baselineRuns } = baseline.summary;
		const { passes, runs } = plugin.summary;
		lines.push(
			`  \`${id}\`  Baseline ${without}/${baselineRuns} \u00B7 Plugin ${passes}/${runs}`,
		);
	}

	if (lines.length > 0) {
		lines.unshift(paint('bold', 'Saturated Targets'));
		lines.push(
			paint(
				'dim',
				'Set `role: canary` in the `+prompt.md` of each Case to guard this behavior. Then add harder Targets.',
			),
		);
	}
	return lines;
}
