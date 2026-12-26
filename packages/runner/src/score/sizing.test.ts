import { describe, expect, test } from 'vitest';

import { plannedRuns, sizedCasesOf, waveStopOf } from './sizing.ts';

describe(plannedRuns, () => {
	test('a fractional score at the precision target needs no Second Wave', () => {
		expect.assertions(1);

		// Opposite changes give a paired half-width of 0.06995910643261477.
		// At 80% power the detectable effect lands exactly on the target of 0.1.
		const score = 0.27787215486032696;
		const gain = [score, score, score];
		const zero = [0, 0, 0];
		const cases = Array.from({ length: 32 }, () => [
			{ plugin: gain, baseline: zero },
			{ plugin: zero, baseline: gain },
		]).flat();

		expect(plannedRuns(cases, { runs: 3, maxRuns: 5 })).toBe(3);
	});

	// With every run passing, only the Newcombe interval has width: its half-width is
	// 3.84 / (n + 3.84) over n = 12 × runs pooled runs, times 1.43 for 80% power. At 4 runs that is
	// 0.106, above the target; at 5 runs it is 0.086.
	test('12 canaries that pass every run of a first wave plan a wave to the fewest runs that reach the target', () => {
		expect.assertions(1);

		expect(plannedRuns(same(12, passes(2)), { runs: 2, maxRuns: 10 })).toBe(5);
	});

	test('12 canaries that pass every one of 5 runs plan no second wave', () => {
		expect.assertions(1);

		expect(plannedRuns(same(12, passes(5)), { runs: 5, maxRuns: 10 })).toBe(5);
	});

	test('a role with one counted case plans no second wave and needs more cases', () => {
		expect.assertions(2);

		expect(plannedRuns(same(1, passes(2)), { runs: 2, maxRuns: 10 })).toBe(2);
		expect(waveStopOf(same(1, passes(2)), { runs: 2, maxRuns: 10 })).toStrictEqual({
			runs: 2,
			reason: 'needs-cases',
		});
	});

	test('a role whose cases disagree beyond the target spends its runs up to the limit', () => {
		expect.assertions(2);

		// The plugin always wins two cases and always loses the other two: no run noise, all spread.
		const cases = [
			{ baseline: [0, 0], plugin: [1, 1] },
			{ baseline: [1, 1], plugin: [0, 0] },
			{ baseline: [0, 0], plugin: [1, 1] },
			{ baseline: [1, 1], plugin: [0, 0] },
		];
		expect(plannedRuns(cases, { runs: 2, maxRuns: 10 })).toBe(10);
		expect(plannedRuns(cases, { runs: 10, maxRuns: 10 })).toBe(10);
	});

	test('a role that misses the target within the limit spends its runs up to the limit', () => {
		expect.assertions(2);

		expect(plannedRuns(same(12, passes(2)), { runs: 2, maxRuns: 4 })).toBe(4);
		expect(plannedRuns(same(12, passes(4)), { runs: 4, maxRuns: 4 })).toBe(4);
	});

	// Half of 12 cases pass and half fail in both conditions. Each case has one run. The pooled
	// bound of one run is 0.25 per condition. The paired half-width at K runs is then
	// t(0.975, 11) = 2.201 times sqrt(0.5 / 12K), which meets the target only from K = 42. Without
	// the bound, the Newcombe interval alone would meet it near K = 33.
	test('a role whose cases have one run each takes the run noise from the pooled bound', () => {
		expect.assertions(1);

		const cases = [...same(6, [1]), ...same(6, [0])];
		expect(plannedRuns(cases, { runs: 1, maxRuns: 50 })).toBe(42);
	});
});

describe(waveStopOf, () => {
	// As in the first test of `plannedRuns`: 12 canaries that pass every run detect 0.106 at 4 runs and
	// 0.086 at 5 runs, against the target of 0.1.
	test('a second wave that reaches the target stops as reached', () => {
		expect.assertions(1);

		expect(waveStopOf(same(12, passes(5)), { runs: 5, maxRuns: 10 })).toStrictEqual({
			runs: 5,
			reason: 'reached',
		});
	});

	test('a second wave below maxRuns that misses the target fell short and names the runs that reach it', () => {
		expect.assertions(1);

		expect(waveStopOf(same(12, passes(4)), { runs: 4, maxRuns: 10 })).toStrictEqual({
			runs: 4,
			reason: 'fell-short',
			needed: 5,
		});
	});

	test('a second wave at maxRuns names what would reach the target', () => {
		expect.assertions(2);

		// More runs would narrow the Newcombe interval to the target; the spread of these cases is 0.
		expect(waveStopOf(same(12, passes(4)), { runs: 4, maxRuns: 4 })).toStrictEqual({
			runs: 4,
			reason: 'max-runs',
			needed: 5,
		});
		// The plugin always wins two cases and always loses two: only the spread between them is left.
		const cases = [
			{ baseline: [0, 0, 0], plugin: [1, 1, 1] },
			{ baseline: [1, 1, 1], plugin: [0, 0, 0] },
			{ baseline: [0, 0, 0], plugin: [1, 1, 1] },
			{ baseline: [1, 1, 1], plugin: [0, 0, 0] },
		];
		expect(waveStopOf(cases, { runs: 3, maxRuns: 3 })).toStrictEqual({
			runs: 3,
			reason: 'needs-cases',
		});
	});

	// As in the test of `plannedRuns` with one run per case: the pooled bound meets the target only
	// from 42 runs. The search doubles past 42 and then narrows back to it.
	test('names runs far beyond maxRuns', () => {
		expect.assertions(1);

		const cases = [...same(6, [1]), ...same(6, [0])];
		expect(waveStopOf(cases, { runs: 1, maxRuns: 1 })).toStrictEqual({
			runs: 1,
			reason: 'max-runs',
			needed: 42,
		});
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
	test('a Case counts only with a completed or blocked Run in each Condition as a Verdict counts it', () => {
		expect.assertions(1);

		const runs = [
			{ case: 'a', condition: 'baseline', status: 'completed', score: 1 },
			{ case: 'a', condition: 'plugin', status: 'completed', score: 0.5 },
			{ case: 'a', condition: 'plugin', status: 'errored', score: 0 },
			{ case: 'a', condition: 'plugin', status: 'blocked', score: 0 },
			{ case: 'b', condition: 'baseline', status: 'completed', score: 1 },
			{ case: 'b', condition: 'plugin', status: 'errored', score: 0 },
		] as const;
		expect(sizedCasesOf(['a', 'b'], runs)).toStrictEqual([{ baseline: [1], plugin: [0.5, 0] }]);
	});
});
