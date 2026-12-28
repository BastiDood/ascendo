import { formatRate } from '@ascendo/format';
import { pluginReadings, type PluginReading, type Report } from '@ascendo/reporter';

import type { Paint } from '#output/table.ts';

/** Group readings by Case so long names do not widen every row. */
export function readingLines({ cases, pin }: Report, paint: Paint) {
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
				lines.push(triggerLine(trigger, runs, paint));

				const means: string[] = [];
				if (typeof firedMean !== 'undefined') {
					means.push(`Mean When Fired ${formatRate(firedMean)}`);
				}
				if (typeof skippedMean !== 'undefined') {
					means.push(`Mean When Skipped ${formatRate(skippedMean)}`);
				}
				if (means.length > 0) lines.push(`    ${means.join(' · ')}`);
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
	const count = samples === 0 ? '' : ` · Fired ${fired}/${samples}`;
	return `    \`${label}\`${suffix}${count}`;
}
