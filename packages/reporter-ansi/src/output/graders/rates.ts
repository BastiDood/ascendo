import { formatPassCount, formatPassRateChange, formatRate } from '@ascendo/format';
import {
	conditionLabel,
	graderComparisons,
	type GraderComparison,
	type Report,
} from '@ascendo/reporter';

import { changeCell } from '#output/cells.ts';
import { prepareTable, type Cell, type Paint } from '#output/table.ts';

/** Keep Grader pass rates separate from the mean scores of the Cases. */
export function graderLines({ cases, pin }: Report, paint: Paint) {
	const rows: Cell[][] = [];
	for (const entry of cases) {
		for (const { id, baseline, plugin, change, pinned, effectChange } of graderComparisons(
			entry,
			pin,
		)) {
			if (typeof pinned !== 'undefined') {
				rows.push([
					{ text: `\`${entry.id}\`` },
					{ text: `\`${id}\` (Pin)` },
					{ text: graderPassCount(pinned.baseline), format: 'dim' },
					{ text: graderPassCount(pinned.plugin), format: 'dim' },
					changeCell(pinned.change?.passRateChange, formatPassRateChange),
					{ text: '' },
				]);
			}

			rows.push([
				{ text: `\`${entry.id}\`` },
				{ text: `\`${id}\`` },
				{ text: graderPassCount(baseline), format: 'dim' },
				{ text: graderPassCount(plugin) },
				changeCell(change?.passRateChange, formatPassRateChange),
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
