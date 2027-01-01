import { formatCount, formatRate } from '@ascendo/format';
import {
	conditionLabel,
	roleTitle,
	shortReportId,
	partLabel,
	type PinChange,
	type PinComparison,
	type PinVerdict,
	type SettingChange,
} from '@ascendo/reporter';
import { max } from 'd3-array';

import { INDENT } from '#output/notation.ts';
import { alignedWidths, prepareTable, type Paint } from '#output/table.ts';

import { measuredCells, titleLine, verdictCell } from './cells.ts';

// A report starts in UTC, so that its date does not depend on the time zone of the reader.
const DATE = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

/**
 * Both conditions against the pin that `asc pin` set, one section for each role. The plugin rows
 * decide the exit code; the baseline rows show what a change of the harness did without the plugin, once they ran again on it.
 */
export function pinLines(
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
				'Attempts',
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
	for (const { subject, table } of comparisons) {
		lines.push('', paint('bold', roleTitle(subject.role)), ...table.render(paint, widths));
	}
	return lines;
}

export function formatDate(startedAt: string) {
	return DATE.format(new Date(startedAt));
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

function pinRow(condition: string, comparison: PinVerdict) {
	const { cases, attempts, verdict, excluded } = comparison;
	const others = excluded.map(id => `\`${id}\``).join(', ');
	const note =
		cases === 0
			? 'There are no new Attempts since this Pin.'
			: `There are too few new Attempts for ${others}.`;
	return [
		{ text: condition },
		...measuredCells(comparison),
		verdictCell(verdict),
		{ text: formatCount(attempts) },
		{ text: excluded.length === 0 ? '' : note },
	];
}

interface Listing {
	readonly label: string;
	readonly items: readonly string[];
}
