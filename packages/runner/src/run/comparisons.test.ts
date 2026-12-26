import { describe, expect, test } from 'vitest';

import { caseEnforcement, decideComparison } from './comparisons.ts';
import { caseOf, checkOf, judgeOf } from './discover/case.fixture.ts';
import { blockedGrades } from './grade/index.ts';

const THIRD = { passes: 1, per: 3 };
const MINIMUM = {
	grader: 'refund.ts',
	source: '+config.ts',
	policy: 'minPassRateChange',
	limit: THIRD,
} as const;
const DROP = { ...MINIMUM, policy: 'maxPassRateDrop' } as const;
const EFFECT = { ...MINIMUM, policy: 'maxEffectDrop' } as const;
const NONE = { passes: 0, runs: 3 };
const ONE = { passes: 1, runs: 3 };
const TWO = { passes: 2, runs: 3 };
const ALL = { passes: 3, runs: 3 };

test('a blocked Run leaves the requirements of every Grader of its Case unresolved', () => {
	expect.assertions(2);

	const yes = caseOf({ graders: [checkOf('refund.ts')], judges: [judgeOf('tone.md')] });
	const { unresolved, blocked } = caseEnforcement(
		['refund.ts', 'tone.md'].map(grader => ({
			grader,
			source: '+config.ts',
			policy: 'maxFailureRate' as const,
			limit: { failures: 0, per: 1 },
		})),
		[
			{
				case: 'refund',
				attempt: 2,
				condition: 'plugin',
				status: 'blocked',
				graders: blockedGrades(yes, 'refund/ask'),
			},
		],
		{ id: 'refund', requirements: [] },
	);
	expect(unresolved).toMatchObject([
		{ grader: 'refund.ts', misses: [], unavailable: [2] },
		{ grader: 'tone.md', misses: [], unavailable: [2] },
	]);
	expect(blocked).toStrictEqual([2]);
});

describe(decideComparison, () => {
	test('compares exact fractions even when subtraction rounds across the boundary', () => {
		expect.assertions(3);

		expect(decideComparison(DROP, { plugin: TWO, pinnedPlugin: ALL })).toMatchObject({
			decision: 'passed',
			change: { lower: -1 / 3, upper: -1 / 3 },
		});
		expect(decideComparison(MINIMUM, { baseline: TWO, plugin: ALL })).toMatchObject({
			decision: 'passed',
			change: { lower: 1 / 3, upper: 1 / 3 },
		});
		expect(
			decideComparison(
				{
					...MINIMUM,
					limit: { passes: 3_000_000_000_000_001, per: 9_000_000_000_000_002 },
				},
				{ baseline: NONE, plugin: ONE },
			),
		).toMatchObject({ decision: 'failed' });
	});

	test('distinguishes insufficient improvement from an unattainable minimum', () => {
		expect.assertions(3);

		const missed = decideComparison(MINIMUM, { baseline: TWO, plugin: TWO });
		expect(missed.decision).toBe('failed');
		expect(missed).not.toHaveProperty('reason');
		expect(decideComparison(MINIMUM, { baseline: ALL, plugin: ALL })).toMatchObject({
			decision: 'unattainable',
			change: { lower: 0, upper: 0 },
			ceiling: 0,
		});
	});

	test('a negative minimum permits a bounded decrease without a Pin', () => {
		expect.assertions(2);
		const allowed = { ...MINIMUM, limit: { passes: -1, per: 3 } };
		expect(decideComparison(allowed, { baseline: TWO, plugin: ONE })).toMatchObject({
			decision: 'passed',
		});
		expect(decideComparison(allowed, { baseline: TWO, plugin: NONE })).toMatchObject({
			decision: 'failed',
		});
	});

	test('a rising Baseline can reduce Plugin Effect without reducing the Plugin pass rate', () => {
		expect.assertions(2);
		const evidence = {
			plugin: ALL,
			baseline: TWO,
			pinnedPlugin: { passes: 5, runs: 5 },
			pinnedBaseline: { passes: 1, runs: 5 },
		};

		expect(decideComparison(DROP, evidence)).toMatchObject({
			decision: 'passed',
			change: { lower: 0, upper: 0 },
		});
		expect(decideComparison(EFFECT, evidence)).toMatchObject({
			decision: 'unattainable',
			change: { lower: -7 / 15, upper: -7 / 15 },
			ceiling: -7 / 15,
		});
	});

	test('allows equality at the ceiling in Changes Since Pin', () => {
		expect.assertions(2);

		const evidence = { plugin: ALL, baseline: TWO, pinnedPlugin: TWO, pinnedBaseline: NONE };
		expect(decideComparison(EFFECT, evidence)).toStrictEqual({
			...EFFECT,
			decision: 'passed',
			change: { lower: -1 / 3, upper: -1 / 3 },
		});
		expect(decideComparison(EFFECT, { ...evidence, plugin: TWO })).toStrictEqual({
			...EFFECT,
			decision: 'failed',
			change: { lower: -2 / 3, upper: -2 / 3 },
		});
	});

	test('uses the entire range of signed effects including a reversal of both Conditions', () => {
		expect.assertions(3);
		const evidence = { plugin: NONE, baseline: ALL, pinnedPlugin: ALL, pinnedBaseline: NONE };

		expect(decideComparison(EFFECT, evidence)).toMatchObject({
			decision: 'unattainable',
			change: { lower: -2, upper: -2 },
		});
		expect(
			decideComparison({ ...EFFECT, limit: { passes: 2, per: 1 } }, evidence),
		).toMatchObject({ decision: 'passed' });
		expect(
			decideComparison(EFFECT, {
				plugin: ALL,
				baseline: NONE,
				pinnedPlugin: NONE,
				pinnedBaseline: ALL,
			}),
		).toMatchObject({ decision: 'passed', change: { lower: 2, upper: 2 } });
	});

	test('requires only relevant evidence and never substitutes zero for a missing rate', () => {
		expect.assertions(6);
		const evidence = { plugin: ONE, pinnedPlugin: TWO, baseline: NONE };
		expect(decideComparison(DROP, evidence)).toMatchObject({ decision: 'passed' });
		expect(decideComparison(EFFECT, evidence)).toMatchObject({
			decision: 'unresolved',
			reason: 'missing-pinned-baseline',
		});
		expect(decideComparison(DROP, { plugin: ONE })).toMatchObject({
			decision: 'unresolved',
			reason: 'missing-pinned-plugin',
		});
		expect(decideComparison(MINIMUM, { plugin: ONE })).toMatchObject({
			decision: 'unresolved',
			reason: 'incomplete-baseline',
		});
		expect(decideComparison(DROP, { plugin: { passes: 0, runs: 0 } })).toMatchObject({
			decision: 'unresolved',
			reason: 'incomplete-plugin',
		});
		expect(decideComparison({ ...EFFECT, limit: null }, {})).toMatchObject({
			decision: 'cleared',
		});
	});
});

describe('comparison evidence', () => {
	const grade = {
		kind: 'check',
		id: MINIMUM.grader,
		score: 1,
		value: true,
		reused: true,
		weight: 1,
		zeroOnFailure: false,
	} as const;
	const run = {
		case: 'refund',
		condition: 'plugin',
		attempt: 1,
		status: 'completed',
		graders: [grade],
	} as const;
	const runs = [run, { ...run, condition: 'baseline' }] as const;
	const tally = { id: MINIMUM.grader, passes: 2, runs: 3, total: 2 };

	test('uses opposite endpoints of each uncertain Condition', () => {
		expect.assertions(1);
		const pin = {
			cases: { refund: { runs: 3, total: 2 } },
			graders: { refund: { baseline: [tally], plugin: [tally] } },
		};
		const evidence = [
			...runs,
			{ ...run, attempt: 2, condition: 'baseline' as const, status: 'errored' as const },
		];
		const { comparisons } = caseEnforcement([], evidence, {
			id: 'refund',
			requirements: [MINIMUM, DROP, EFFECT],
			pin,
		});
		expect(comparisons).toMatchObject([
			{ decision: 'unresolved', reason: 'uncertain', change: { lower: 0, upper: 0.5 } },
			{ decision: 'passed', change: { lower: 1 / 3, upper: 1 / 3 } },
			{ decision: 'passed', change: { lower: 0, upper: 0.5 } },
		]);
	});

	test('carries unavailable results and confirmed failures on errored Runs through a Pin', () => {
		expect.assertions(1);
		const pin = {
			cases: { refund: { runs: 3, total: 2 } },
			graders: {
				refund: {
					baseline: [{ ...tally, errored: { runs: 1, failures: 1 } }],
					plugin: [{ ...tally, unavailable: 1, errored: { runs: 1, failures: 0 } }],
				},
			},
		};
		const { comparisons } = caseEnforcement([], runs, {
			id: 'refund',
			requirements: [DROP, EFFECT],
			pin,
		});
		expect(comparisons).toMatchObject([
			{ decision: 'passed', change: { lower: 0, upper: 0.5 } },
			{ decision: 'unresolved', reason: 'uncertain', change: { lower: -0.5, upper: 0 } },
		]);
	});

	test('uses the most favorable Baseline to determine whether an improvement is attainable', () => {
		expect.assertions(2);
		expect(
			decideComparison(MINIMUM, { plugin: ALL, baseline: { ...TWO, unknown: 1 } }),
		).toMatchObject({
			decision: 'unresolved',
			change: { lower: 0, upper: 1 / 3 },
		});
		expect(
			decideComparison(MINIMUM, {
				plugin: ALL,
				baseline: { passes: 3, runs: 4, unknown: 1 },
			}),
		).toMatchObject({
			decision: 'unattainable',
			ceiling: 0.25,
		});
	});

	test('distinguishes an absent Pin from an unmatched Case and a missing tally', () => {
		expect.assertions(3);
		const input = { id: 'refund', requirements: [DROP] };
		const interrupted = [
			{ case: 'refund', attempt: 1, condition: 'plugin', status: 'interrupted' },
		] as const;
		const { comparisons: absent } = caseEnforcement([], interrupted, input);
		const { comparisons: unmatched } = caseEnforcement([], runs, {
			...input,
			pin: { cases: {} },
		});
		const { comparisons: missing } = caseEnforcement([], runs, {
			...input,
			pin: { cases: { refund: { runs: 2, total: 1 } } },
		});
		expect(absent).toMatchObject([{ reason: 'missing-pin' }]);
		expect(unmatched).toMatchObject([{ reason: 'unmatched-case' }]);
		expect(missing).toMatchObject([{ reason: 'missing-pinned-plugin' }]);
	});
});
