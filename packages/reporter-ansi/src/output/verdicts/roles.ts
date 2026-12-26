import { formatCount, formatRate } from '@ascendo/format';
import {
	conditionLabel,
	roleTitle,
	type ComparedCaseSummary,
	type Mode,
	type Report,
	type RoleMeasurement,
	type RoleVerdict,
	type SizedVerdict,
	type WaveStop,
} from '@ascendo/reporter';

import { changeCell, rateText } from '#output/cells.ts';
import { alignedWidths, prepareTable, type Paint } from '#output/table.ts';

import { excludedNote, measuredCells, reference, titleLine, verdictCell } from './cells.ts';

/** The verdicts go from the targets to the canaries. */
export function roleSections(report: Report, paint: Paint) {
	const { cases, verdicts, confidence } = report;
	const byRole = Map.groupBy(cases, ({ role }) => role);
	return verdicts.map(verdict =>
		comparedRoleLines(
			verdict,
			confidence,
			paint,
			waveLines(report, verdict),
			byRole.get(verdict.role) ?? [],
		),
	);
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
			{ text: flags.map(({ kind }) => kind).join(', ') },
		]),
	});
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
				...measuredCells(verdict),
				{ text: excludedNote(verdict.excluded) },
			],
		],
	});
	const widths = alignedWidths(3, [cases.widths, verdictTable.widths]);
	return [
		titleLine(roleTitle(verdict.role), paint, verdict),
		...waves.map(paint.bind(null, 'dim')),
		...cases.render(paint, widths),
		'',
		...verdictTable.render(paint, widths),
	];
}

interface Precision extends Pick<SizedVerdict, 'waves'> {
	readonly measured?: Pick<RoleMeasurement, 'detectable'>;
}

/** Keep machine-readable reasons in the report. Show one action for each stop in the terminal. */
export function waveLines(
	{ mode, sizing: { target }, power }: Pick<Report, 'mode' | 'sizing' | 'power'>,
	{ waves, measured }: Precision,
) {
	const lines: string[] = [];
	const goal = `Target ${formatRate(target)} at ${formatRate(power)} power`;
	if (typeof measured !== 'undefined') {
		lines.push(`Estimated Detectable Effect ${formatRate(measured.detectable)} · ${goal}`);
	} else if (typeof waves !== 'undefined') {
		lines.push(goal);
	}

	if (typeof waves !== 'undefined') {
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
			return 'Add distinct cases to reach the target.';
	}
}
