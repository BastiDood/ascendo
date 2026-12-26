import { isCounted, sessionTotal, type RunRecord } from '@ascendo/reporter';
import { mean } from 'd3-array';

/**
 * The mean cost of all messages of the counted attempts that the harness priced. It rounds to whole cents as it
 * prints, so that equal costs differ by exactly nothing. Null without such an attempt.
 */
export function meanCostOf(runs: readonly RunRecord[]) {
	const costs = runs.reduce<number[]>((priced, run) => {
		if (run.status === 'interrupted' || !isCounted(run.status)) return priced;

		const cost = sessionTotal(run, 'costUsd');
		if (typeof cost === 'number') priced.push(cost);
		return priced;
	}, []);
	const average = mean(costs);
	return typeof average === 'undefined' ? null : Math.round(average * 100) / 100;
}
