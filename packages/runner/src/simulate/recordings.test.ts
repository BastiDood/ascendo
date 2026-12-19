import { assert, expect, test } from 'vitest';

import type { Condition } from '#run/condition.ts';

import { runTrial, type Draw } from './index.ts';
import { simulatedRoots } from './recordings.ts';

test('errors leave the same completed pairs for scoring and grouping', () => {
	expect.assertions(4);
	const { verdict } = runTrial({
		role: 'target',
		cases: 5,
		roots: simulatedRoots([3, 1, 1]),
		draw: unequalDraw,
	});

	expect(verdict.estimate).toBeCloseTo(0.2);
	expect(verdict.excluded).toStrictEqual(['1']);
	expect(verdict.recordings).toStrictEqual({ cases: 4, roots: 3, largest: 2 });
	expect(verdict.verdict).toBe('INCONCLUSIVE');
});

test('a single start needs more Cases even when every Run improves', () => {
	expect.assertions(4);
	const { verdict, reason, runs } = fixedTrial({ plugin: 1, baseline: 0 }, [6]);
	expect(verdict.verdict).toBe('INCONCLUSIVE');
	expect(verdict.interval).toStrictEqual({ lower: -1, upper: 1 });
	expect(reason).toBe('needs-cases');
	expect(runs).toBe(3);
});

test('consistent gains and losses across distinct starts still decide the Verdict', () => {
	expect.assertions(4);
	const sizes = Array.from({ length: 9 }, () => 2);
	const { verdict: gain } = fixedTrial({ plugin: 1, baseline: 0 }, sizes);
	const { verdict: loss } = fixedTrial({ plugin: 0, baseline: 1 }, sizes);

	// All nine factors equal two. The first scale receives half of the 2.5% tail.
	const lower = 2 * (1 / 80) ** (1 / 9) - 1;

	assert(typeof gain.interval !== 'undefined');
	assert(typeof loss.interval !== 'undefined');

	expect(gain.interval.lower).toBeCloseTo(lower, 10);
	expect(loss.interval.upper).toBeCloseTo(-lower, 10);
	expect(gain.verdict).toBe('IMPROVED');
	expect(loss.verdict).toBe('REGRESSED');
});

test('opposing branches can establish a gain while the planner still budgets for their spread', () => {
	expect.assertions(5);

	// Each pair gains 1 and loses 0.86. The mean gain of 0.07 clears the shared and pooled
	// bounds. The paired half-width exceeds 0.11 even with no noise between Runs.
	const roots = simulatedRoots(Array.from({ length: 120 }, () => 2));
	const { verdict, runs, reason } = runTrial({
		role: 'target',
		cases: roots.size,
		roots,
		draw: opposingDraw,
	});

	expect(verdict.estimate).toBeCloseTo(0.07);
	expect(verdict.verdict).toBe('IMPROVED');
	expect(verdict.detectable).toBeLessThan(0.1);
	expect(runs).toBe(5);
	expect(reason).toBe('needs-cases');
});

test('the planner cannot replace distinct starts with more Runs', () => {
	expect.assertions(5);
	const {
		runs,
		reason,
		verdict: few,
	} = fixedTrial({ plugin: 1, baseline: 1 }, [2, 2, 2, 2, 2, 2]);
	const { reason: stop, verdict: many } = fixedTrial(
		{ plugin: 1, baseline: 1 },
		Array.from({ length: 100 }, () => 2),
	);
	expect(runs).toBe(3);
	expect(reason).toBe('needs-cases');
	expect(few.verdict).toBe('INCONCLUSIVE');
	expect(stop).toBe('reached');
	expect(many.verdict).toBe('SUSTAINED');
});

test('the best possible precision depends on both the number and size of shared starts', () => {
	expect.assertions(4);
	// The detectable effect at zero difference falls below 0.1 between 60 and 61 pairs.
	const pairs = Array.from({ length: 60 }, () => 2);
	const gain = { plugin: 1, baseline: 0 };
	const { runs: few } = fixedTrial(gain, pairs);
	const { runs: enough } = fixedTrial(gain, [...pairs, 2]);
	const { runs: uneven } = fixedTrial(gain, [...pairs, 3]);
	const { reason: equal } = fixedTrial({ plugin: 1, baseline: 1 }, [...pairs, 2]);

	expect(few).toBe(3);
	expect(enough).toBe(5);
	expect(uneven).toBe(3);
	expect(equal).toBe('reached');
});

test('excluded Cases can recover in the Second Wave and bring the target within reach', () => {
	expect.assertions(3);
	const roots = simulatedRoots(Array.from({ length: 61 }, () => 2));
	const { runs, reason, verdict } = runTrial({
		role: 'canary',
		cases: roots.size,
		roots,
		draw: recoveringDraw,
	});
	expect(runs).toBe(5);
	expect(reason).toBe('reached');
	expect(verdict.cases).toBe(122);
});

function opposingDraw(index: number, condition: Condition) {
	const scores = index % 2 === 0 ? { plugin: 1, baseline: 0 } : { plugin: 0, baseline: 0.86 };
	return { status: 'completed', score: scores[condition] } satisfies Draw;
}

function recoveringDraw(index: number, condition: Condition, attempt: number) {
	const error = index < 2 && condition === 'plugin' && attempt < 3;
	return { status: error ? 'errored' : 'completed', score: 1 } satisfies Draw;
}

function unequalDraw(index: number, condition: Condition, attempt: number): Draw {
	if (condition === 'baseline') {
		switch (index) {
			case 1:
				return { status: 'errored', score: 0.2 };
			case 3:
				return { status: attempt >= 2 ? 'errored' : 'completed', score: 0.2 };
			default:
				return { status: 'completed', score: 0.2 };
		}
	}
	return {
		status: index === 2 && attempt >= 3 ? 'errored' : 'completed',
		score: index < 3 ? 0.3 : 0.5,
	};
}

function fixedTrial({ baseline, plugin }: Record<Condition, number>, sizes: readonly number[]) {
	const reference = { status: 'completed', score: baseline } satisfies Draw;
	const subject = { status: 'completed', score: plugin } satisfies Draw;
	const roots = simulatedRoots(sizes);
	return runTrial({
		role: plugin === baseline ? 'canary' : 'target',
		cases: roots.size,
		roots,
		draw: (_, condition) => (condition === 'plugin' ? subject : reference),
	});
}
