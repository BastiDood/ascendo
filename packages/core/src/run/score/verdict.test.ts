import { assert, describe, expect, test } from 'vitest';

import type { PlannedTurn } from '#run/plan/index.ts';

import { hypothesisOf, judgeRoles, NON_REGRESSION, verdictOf, type JudgedCase } from './verdict.ts';

const target = hypothesisOf('target');
const canary = hypothesisOf('canary');

describe(verdictOf, () => {
	test('a target improves only when the whole interval lies above 0', () => {
		expect.assertions(3);

		expect(verdictOf(target, { lower: 0.05, upper: 0.4 })).toBe('IMPROVED');
		expect(verdictOf(target, { lower: -0.05, upper: 0.4 })).toBe('INCONCLUSIVE');
		expect(verdictOf(target, { lower: -0.4, upper: -0.05 })).toBe('REGRESSED');
	});

	test('a canary holds within the margin and regresses only beyond it', () => {
		expect.assertions(3);

		expect(verdictOf(canary, { lower: -0.09, upper: 0.05 })).toBe('SUSTAINED');
		expect(verdictOf(canary, { lower: -0.3, upper: -0.05 })).toBe('INCONCLUSIVE');
		expect(verdictOf(canary, { lower: -0.3, upper: -0.15 })).toBe('REGRESSED');
	});

	test('an interval that touches the margin decides nothing', () => {
		expect.assertions(2);

		expect(verdictOf(target, { lower: 0, upper: 0.4 })).toBe('INCONCLUSIVE');
		expect(verdictOf(canary, { lower: -0.3, upper: -0.1 })).toBe('INCONCLUSIVE');
	});

	test('against the pin, every role improves above 0, holds within the margin, and regresses beyond it', () => {
		expect.assertions(4);

		expect(verdictOf(NON_REGRESSION, { lower: 0.05, upper: 0.4 })).toBe('IMPROVED');
		expect(verdictOf(NON_REGRESSION, { lower: -0.09, upper: 0.4 })).toBe('SUSTAINED');
		expect(verdictOf(NON_REGRESSION, { lower: -0.3, upper: 0.05 })).toBe('INCONCLUSIVE');
		expect(verdictOf(NON_REGRESSION, { lower: -0.3, upper: -0.15 })).toBe('REGRESSED');
	});
});

describe(judgeRoles, () => {
	test('keeps a fractional Canary at the numerical boundary of the margin inconclusive', () => {
		expect.assertions(1);

		const [result] = judgeRoles(
			[
				{
					id: 'a',
					role: 'canary',
					subject: { runs: 1, total: 0.8699517011148258 },
					reference: { runs: 2, total: 0 },
				},
			],
			hypothesisOf,
		);

		assert(typeof result !== 'undefined');

		expect(result.verdict).toBe('INCONCLUSIVE');
	});

	test('takes the Newcombe bound when the paired interval collapses and still gives the detectable effect when it improves', () => {
		expect.assertions(3);

		// Every difference is 1. The paired interval is thus the point 1. 18/18 against 0/18 sets the lower bound.
		const [targets] = judgeRoles(
			Array.from({ length: 6 }, (_, index) => judged(`t${index}`, 'target', 3, 0)),
			hypothesisOf,
		);

		assert(typeof targets?.interval !== 'undefined');

		expect(targets.interval.lower).toBeCloseTo(0.7513, 4);
		expect(targets.verdict).toBe('IMPROVED');
		// The longer side is 1 - 0.7513 because the upper bound stays at 1.
		expect(targets.detectable).toBeCloseTo((1 - 0.7513) * (1 + 0.8416 / 1.96), 3);
	});

	test('judges one case on the Newcombe interval of its fractional passes', () => {
		expect.assertions(2);

		// 2.5 fractional passes of 3 against 0 of 3.
		const [targets] = judgeRoles([judged('a', 'target', 2.5, 0)], hypothesisOf);

		assert(typeof targets?.interval !== 'undefined');

		expect(targets.interval.lower).toBeCloseTo(0.0658, 4);
		expect(targets.interval.upper).toBeCloseTo(0.9823, 4);
	});

	test('takes the detectable effect from the longer side of an asymmetric interval', () => {
		expect.assertions(1);

		// 3/3 against 1.5/3 gives [-0.1751, 0.8747] around 0.5; the lower side is the longer one.
		const [targets] = judgeRoles([judged('a', 'target', 3, 1.5)], hypothesisOf);

		assert(typeof targets !== 'undefined');

		expect(targets.detectable).toBeCloseTo(0.6751 * (1 + 0.8416 / 1.96), 3);
	});

	test('widens the interval to the paired spread, clips it to 1, and gives the detectable effect', () => {
		expect.assertions(6);

		// The differences are 1, 0, and 1: a mean of 2/3 with a standard error of 1/3.
		const [targets] = judgeRoles(
			[judged('a', 'target', 3, 0), judged('b', 'target', 3, 3), judged('c', 'target', 3, 0)],
			hypothesisOf,
		);

		assert(typeof targets?.interval !== 'undefined');

		expect(targets.subjectMean).toBe(1);
		expect(targets.referenceMean).toBeCloseTo(1 / 3);
		expect(targets.estimate).toBeCloseTo(2 / 3);
		expect(targets.interval.lower).toBeCloseTo(2 / 3 - 4.3027 / 3, 3);
		expect(targets.interval.upper).toBe(1);
		// The half-width of the unclipped interval, times 1 + z(0.8) / z(0.975).
		expect(targets.detectable).toBeCloseTo((4.3027 / 3) * (1 + 0.8416 / 1.96), 3);
	});

	test('names the cases without a completed run on both sides', () => {
		expect.assertions(1);

		const withoutReference = {
			id: 'a',
			role: 'target',
			subject: { runs: 1, total: 1 },
			reference: { runs: 0, total: 0 },
		} satisfies JudgedCase;
		const withoutSubject = {
			id: 'b',
			role: 'target',
			subject: { runs: 0, total: 0 },
			reference: { runs: 1, total: 1 },
		} satisfies JudgedCase;

		expect(judgeRoles([withoutReference, withoutSubject], hypothesisOf)).toStrictEqual([
			{
				role: 'target',
				test: 'superiority',
				margin: 0,
				cases: 0,
				excluded: ['a', 'b'],
				verdict: 'INCONCLUSIVE',
			},
		]);
	});

	test('judges the targets before the canaries, each with its own test', () => {
		expect.assertions(1);

		const verdicts = judgeRoles(
			[judged('c', 'canary', 3, 3), judged('t', 'target', 3, 0)],
			hypothesisOf,
		);

		expect(verdicts.map(({ role, test }) => [role, test])).toStrictEqual([
			['target', 'superiority'],
			['canary', 'non-inferiority'],
		]);
	});

	test('sustains canaries that pass every run in both conditions only with enough of them', () => {
		expect.assertions(3);

		const [twelve] = judgeRoles(canaries(12), hypothesisOf);
		const [eight] = judgeRoles(canaries(8), hypothesisOf);

		// 36/36 against 36/36 keeps the Newcombe interval wide where the paired one collapses.

		assert(typeof twelve?.interval !== 'undefined');

		expect(twelve.interval.lower).toBeCloseTo(-0.0964, 4);
		expect(twelve.verdict).toBe('SUSTAINED');

		assert(typeof eight !== 'undefined');

		expect(eight.verdict).toBe('INCONCLUSIVE');
	});
});

describe('shared Recordings', () => {
	test('keeps Newcombe when the bound across starts alone would report a gain against the Pin', () => {
		expect.assertions(2);

		// Each pair gains 0.05 in total. The shared lower bound is
		// 1.025 * (1/80)^(1/200) - 1 > 0. The pooled rates are too close to establish a gain.
		const roots = new Map<string, PlannedTurn>();
		const cases: JudgedCase[] = [];

		for (let i = 0; i < 200; ++i) {
			const root: PlannedTurn = {};
			roots.set(`gain-${i}`, root);
			roots.set(`loss-${i}`, root);
			cases.push(judged(`gain-${i}`, 'target', 3, 0), judged(`loss-${i}`, 'target', 0, 2.85));
		}

		const [result] = judgeRoles(cases, () => NON_REGRESSION, roots);

		assert(typeof result?.interval !== 'undefined');
		expect(result.interval.lower).toBeCloseTo(-0.015, 3);
		expect(result.verdict).toBe('SUSTAINED');
	});

	test('keeps Case weights when all gains come from a single start', () => {
		expect.assertions(4);

		const root: PlannedTurn = {};
		const shared = Array.from({ length: 6 }, (_, i) => judged(`shared-${i}`, 'target', 3, 0));
		const standalone = Array.from({ length: 6 }, (_, i) =>
			judged(`alone-${i}`, 'target', 3, 3),
		);
		const cases = [...shared, ...standalone];
		const roots = new Map(shared.map(({ id }) => [id, root] as const));
		const [ordinary] = judgeRoles(cases, hypothesisOf);
		const [withRoots] = judgeRoles(cases, hypothesisOf, roots);

		assert(typeof ordinary !== 'undefined');
		assert(typeof withRoots !== 'undefined');

		expect(ordinary.verdict).toBe('IMPROVED');
		expect(withRoots.estimate).toBe(ordinary.estimate);
		expect(withRoots.interval).toStrictEqual({ lower: -1, upper: 1 });
		expect(withRoots.verdict).toBe('INCONCLUSIVE');
	});

	test('requires distinct starts to sustain a Canary', () => {
		expect.assertions(4);

		const cases = canaries(12);
		const root: PlannedTurn = {};
		const shared = new Map(cases.map(({ id }) => [id, root] as const));
		const distinct = new Map(cases.map(({ id }) => [id, {}] as const));
		const [one] = judgeRoles(cases, hypothesisOf, shared);
		const [many] = judgeRoles(cases, hypothesisOf, distinct);

		assert(typeof one !== 'undefined');
		assert(typeof many !== 'undefined');

		expect(one.verdict).toBe('INCONCLUSIVE');
		expect(many.verdict).toBe('SUSTAINED');
		expect(one.recordings).toStrictEqual({
			cases: 12,
			roots: 1,
			largest: 12,
		});
		expect(many.recordings).toStrictEqual({
			cases: 12,
			roots: 12,
			largest: 1,
		});
	});
});

/** Canaries that pass all three runs in both conditions. */
function canaries(count: number) {
	return Array.from({ length: count }, (_, index) => judged(`c${index}`, 'canary', 3, 3));
}

/** A case with three completed runs in each condition and the given sums of scores. */
function judged(id: string, role: JudgedCase['role'], subject: number, reference: number) {
	return {
		id,
		role,
		subject: { runs: 3, total: subject },
		reference: { runs: 3, total: reference },
	} satisfies JudgedCase;
}
