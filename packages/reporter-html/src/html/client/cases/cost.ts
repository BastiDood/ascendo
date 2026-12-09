import type { RunRecord } from '@ascendo/core';
import { mean } from 'd3-array';

const dollarChange = new Intl.NumberFormat('en-US', {
	style: 'currency',
	currency: 'USD',
	minimumFractionDigits: 2,
	signDisplay: 'exceptZero',
});

/**
 * The mean cost of the completed attempts that the harness priced. It rounds to whole cents as it
 * prints, so that equal costs differ by exactly nothing. Null without such an attempt.
 */
export function meanCostOf(runs: readonly RunRecord[]) {
	const costs = runs.reduce<number[]>((priced, run) => {
		if (run.status === 'completed' && typeof run.session.costUsd === 'number') {
			priced.push(run.session.costUsd);
		}
		return priced;
	}, []);
	const average = mean(costs);
	return typeof average === 'undefined' ? null : Math.round(average * 100) / 100;
}

/** A signed difference of two amounts, such as +$0.04. */
export function formatDollarChange(value: number) {
	return dollarChange.format(value);
}
