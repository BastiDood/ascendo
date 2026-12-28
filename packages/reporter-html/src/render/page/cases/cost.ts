import { sessionTotal, type RunRecord } from '@ascendo/reporter';
import { mean } from 'd3-array';

/**
 * The mean cost of all messages of the attempts that ended without an error and that the harness priced.
 * Cases that share a reply share its cost. It rounds to whole cents as it
 * prints, so that equal costs differ by exactly nothing. Null without such an attempt.
 */
export function meanCostOf(runs: readonly RunRecord[]) {
	const costs = runs.reduce<number[]>((priced, run) => {
		switch (run.status) {
			case 'completed':
			case 'blocked': {
				const cost = sessionTotal(run, 'costUsd');
				if (typeof cost === 'number') priced.push(cost);
				break;
			}
			case 'errored':
			case 'interrupted':
				break;
		}
		return priced;
	}, []);
	const average = mean(costs);
	return typeof average === 'undefined' ? null : Math.round(average * 100) / 100;
}
