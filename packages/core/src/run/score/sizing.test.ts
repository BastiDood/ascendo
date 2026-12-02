import { describe, expect, test } from 'vitest';

import { decide, reasonOf, sizedCasesOf } from './sizing.ts';

describe(decide, () => {
	// With every run passing, only the Newcombe interval has width: its half-width is
	// 3.84 / (n + 3.84) over n = 12 × runs pooled runs, times 1.43 for 80% power. At 4 runs that is
	// 0.106, above the target; at 5 runs it is 0.086.
	test('12 canaries that pass every run of a first wave plan a wave to the fewest runs that reach the target', () => {
		expect.assertions(1);

		expect(decide(same(12, passes(2)), { runs: 2, maxRuns: 10 })).toStrictEqual({
			kind: 'wave',
			runs: 5,
		});
	});

	test('12 canaries that pass every one of 5 runs reach the target', () => {
		expect.assertions(1);

		expect(decide(same(12, passes(5)), { runs: 5, maxRuns: 10 })).toStrictEqual({
			kind: 'stop',
			reason: 'reached',
		});
	});

	test('a role with one counted case needs more cases', () => {
		expect.assertions(1);

		expect(decide(same(1, passes(2)), { runs: 2, maxRuns: 10 })).toStrictEqual({
			kind: 'stop',
			reason: 'needs-cases',
		});
	});

	test('a role whose cases disagree beyond the target spends its runs, then needs more cases', () => {
		expect.assertions(2);

		// The plugin always wins two cases and always loses the other two: no run noise, all spread.
		const cases = [
			{ baseline: [0, 0], plugin: [1, 1] },
			{ baseline: [1, 1], plugin: [0, 0] },
			{ baseline: [0, 0], plugin: [1, 1] },
			{ baseline: [1, 1], plugin: [0, 0] },
		];
		expect(decide(cases, { runs: 2, maxRuns: 10 })).toStrictEqual({ kind: 'wave', runs: 10 });
		expect(decide(cases, { runs: 10, maxRuns: 10 })).toStrictEqual({
			kind: 'stop',
			reason: 'needs-cases',
		});
	});

	test('a role that more runs would bring to the target spends its runs, then stops at the limit', () => {
		expect.assertions(2);

		expect(decide(same(12, passes(2)), { runs: 2, maxRuns: 4 })).toStrictEqual({
			kind: 'wave',
			runs: 4,
		});
		expect(decide(same(12, passes(4)), { runs: 4, maxRuns: 4 })).toStrictEqual({
			kind: 'stop',
			reason: 'max-runs',
		});
	});

	// Half of 12 cases pass and half fail, in both conditions, with one run each. The pooled bound of
	// one run is 0.25 per condition. The paired half-width at K runs is then t(0.975, 11) = 2.201
	// times √(0.5 / 12K), which meets the target only from K = 42. Without the bound, the Newcombe
	// interval alone would meet it near K = 33.
	test('a role whose cases have one run each takes the run noise from the pooled bound', () => {
		expect.assertions(1);

		const cases = [...same(6, [1]), ...same(6, [0])];
		expect(decide(cases, { runs: 1, maxRuns: 50 })).toStrictEqual({ kind: 'wave', runs: 42 });
	});
});

describe(reasonOf, () => {
	// As in the first test of `decide`: 12 canaries that pass every run detect 0.106 at 4 runs and
	// 0.086 at 5 runs, against the target of 0.1.
	test('a second wave that reaches the target stops as reached', () => {
		expect.assertions(1);

		expect(reasonOf(same(12, passes(5)), { runs: 5, maxRuns: 10 })).toBe('reached');
	});

	test('a second wave below maxRuns that misses the target fell short', () => {
		expect.assertions(1);

		expect(reasonOf(same(12, passes(4)), { runs: 4, maxRuns: 10 })).toBe('fell-short');
	});

	test('a second wave at maxRuns names what would reach the target', () => {
		expect.assertions(2);

		// More runs would narrow the Newcombe interval to the target; the spread of these cases is 0.
		expect(reasonOf(same(12, passes(4)), { runs: 4, maxRuns: 4 })).toBe('max-runs');
		// The plugin always wins two cases and always loses two: only the spread between them is left.
		const cases = [
			{ baseline: [0, 0, 0], plugin: [1, 1, 1] },
			{ baseline: [1, 1, 1], plugin: [0, 0, 0] },
			{ baseline: [0, 0, 0], plugin: [1, 1, 1] },
			{ baseline: [1, 1, 1], plugin: [0, 0, 0] },
		];
		expect(reasonOf(cases, { runs: 3, maxRuns: 3 })).toBe('needs-cases');
	});
});

/** `count` cases whose runs score `scores` in both conditions. */
function same(count: number, scores: readonly number[]) {
	return Array.from({ length: count }, () => ({ baseline: scores, plugin: scores }));
}

function passes(runs: number) {
	return Array.from({ length: runs }, () => 1);
}

describe(sizedCasesOf, () => {
	test('a case counts only with a completed run in each condition, as a verdict counts it', () => {
		expect.assertions(1);

		const runs = [
			{ case: 'a', condition: 'baseline', status: 'completed', score: 1 },
			{ case: 'a', condition: 'plugin', status: 'completed', score: 0.5 },
			{ case: 'a', condition: 'plugin', status: 'errored', score: 0 },
			{ case: 'b', condition: 'baseline', status: 'completed', score: 1 },
			{ case: 'b', condition: 'plugin', status: 'errored', score: 0 },
		] as const;
		expect(sizedCasesOf(['a', 'b'], runs)).toStrictEqual([{ baseline: [1], plugin: [0.5] }]);
	});
});
