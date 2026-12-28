import type { CaseShift } from '@ascendo/ui/shift-plot.tsx';

import type { CaseRow } from './runs.ts';

/** Each case of a role whose conditions both have a mean score and a mean cost of an attempt. */
export function shiftsOf(rows: Iterable<CaseRow>) {
	const shifts: CaseShift[] = [];
	for (const {
		summary: { id, baseline, plugin },
		baseline: {
			means: { Cost: from },
		},
		means: { Cost: to },
	} of rows) {
		const baselineScore = baseline.summary.mean;
		const pluginScore = plugin.summary.mean;
		if (
			typeof baselineScore !== 'number' ||
			typeof pluginScore !== 'number' ||
			from === null ||
			to === null
		) {
			continue;
		}

		shifts.push({
			id,
			baseline: { score: baselineScore, cost: from },
			plugin: { score: pluginScore, cost: to },
		});
	}

	return shifts;
}
