import type { RunRecord } from '@ascendo/core';

const dollarChange = new Intl.NumberFormat('en-US', {
	style: 'currency',
	currency: 'USD',
	minimumFractionDigits: 2,
	signDisplay: 'exceptZero',
});

/**
 * The mean cost of the completed attempts that the harness priced, in whole cents, as it prints, so
 * that equal costs differ by exactly nothing. Null without such an attempt.
 */
export function meanCostOf(runs: readonly RunRecord[]) {
	const costs = runs.flatMap(run =>
		run.status !== 'completed' || typeof run.session.costUsd === 'undefined'
			? []
			: [run.session.costUsd],
	);
	return costs.length === 0
		? null
		: Math.round((costs.reduce((total, cost) => total + cost, 0) / costs.length) * 100) / 100;
}

/** A difference of two amounts, with its sign, such as +$0.04. */
export function formatDollarChange(value: number) {
	return dollarChange.format(value);
}
