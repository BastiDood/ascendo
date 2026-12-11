import type { CaseShift } from '@ascendo/ui/shift-plot.tsx';

import { meanCostOf } from './cost.ts';
import type { CaseRow } from './runs.ts';

/** Each case of a role whose conditions both have a mean score and a mean cost of an attempt. */
export function shiftsOf(rows: readonly CaseRow[]) {
	return rows.reduce<CaseShift[]>((shifts, { summary, runs, baseline }) => {
		const { mean: pluginScore } = summary.plugin.summary;
		const { mean: baselineScore } = baseline.result.summary;
		const pluginCost = meanCostOf(runs);
		const baselineCost = meanCostOf(baseline.runs);
		if (
			typeof pluginScore === 'number' &&
			typeof baselineScore === 'number' &&
			typeof pluginCost === 'number' &&
			typeof baselineCost === 'number'
		) {
			shifts.push({
				id: summary.id,
				baseline: { score: baselineScore, cost: baselineCost },
				plugin: { score: pluginScore, cost: pluginCost },
			});
		}
		return shifts;
	}, []);
}
