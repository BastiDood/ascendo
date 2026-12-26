import { pluginReadings, type PluginReading, type Report } from '@ascendo/reporter';

import { rateText } from '#output/cells.ts';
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
