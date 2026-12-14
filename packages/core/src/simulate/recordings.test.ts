import { expect, test } from 'vitest';

import type { Condition } from '#run/condition.ts';

import { runTrial, type Draw } from './index.ts';
import { groupedTrial } from './recordings.ts';

test('unequal numbers of Cases and completed Runs change only the paired uncertainty', () => {
	expect.assertions(5);

	const trial = runTrial({ role: 'target', cases: 5, draw: unequalDraw });
	const { verdict } = groupedTrial(trial, [0, 1, 0, 2, 3]);

	// The four differences are 0.1, 0.1, 0.3, and 0.3. The three sums of residuals
	// are -0.2, 0.1, and 0.1. The standard error is 0.075 on two degrees of freedom.
	const half = 4.30265273 * 0.075;
	expect(verdict.estimate).toBeCloseTo(0.2);
	expect(verdict.estimate).toBe(trial.verdict.estimate);
	expect(verdict.excluded).toStrictEqual(['1']);
	expect(verdict.interval?.lower).toBeCloseTo(0.2 - half, 7);
	expect(verdict.interval?.upper).toBeCloseTo(0.2 + half, 7);
});

test('a single shared root cannot establish a gain across Recordings', () => {
	expect.assertions(3);

	const trial = fixedTrial({ plugin: 1, baseline: 0 });
	const { verdict } = groupedTrial(trial, [0, 0, 0, 0, 0, 0]);

	expect(trial.verdict.verdict).toBe('IMPROVED');
	expect(verdict.verdict).toBe('INCONCLUSIVE');
	expect(verdict.interval).toBeUndefined();
});

test('identical gains across root Turns retain the pooled interval', () => {
	expect.assertions(1);

	const trial = fixedTrial({ plugin: 0.8, baseline: 0.7 });
	const { verdict } = groupedTrial(trial, [0, 0, 0, 1, 1, 2]);

	expect(verdict).toStrictEqual(trial.verdict);
});

function unequalDraw(index: number, condition: Condition, attempt: number): Draw {
	if (condition === 'baseline') {
		const error = index === 1 || (index === 3 && attempt >= 2);
		return { status: error ? 'errored' : 'completed', score: 0.2 };
	}
	return {
		status: index === 2 && attempt >= 3 ? 'errored' : 'completed',
		score: index < 3 ? 0.3 : 0.5,
	};
}

function fixedTrial({ baseline, plugin }: Record<Condition, number>) {
	const reference = { status: 'completed', score: baseline } satisfies Draw;
	const subject = { status: 'completed', score: plugin } satisfies Draw;
	return runTrial({
		role: 'target',
		cases: 6,
		draw: (_, condition) => (condition === 'plugin' ? subject : reference),
	});
}
