import { describe, expect, test } from 'vitest';

import { blockedGrades } from '#grading/index.ts';
import { caseOf, checkOf, judgeOf } from '#suite/discover/cases/case.fixture.ts';

import { caseEnforcement, decideComparison } from './comparisons.ts';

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
const NO_RUNS = { passes: 0, runs: 0 };
const NO_PIN = { plugin: NO_RUNS, baseline: NO_RUNS, pinned: 'missing-pin' } as const;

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

		expect(
			decideComparison(DROP, {
				...NO_PIN,
				plugin: TWO,
				pinned: { plugin: ALL, baseline: NO_RUNS },
			}),
		).toMatchObject({
			decision: 'passed',
			change: { lower: -1 / 3, upper: -1 / 3 },
		});
		expect(decideComparison(MINIMUM, { ...NO_PIN, baseline: TWO, plugin: ALL })).toMatchObject({
			decision: 'passed',
			change: { lower: 1 / 3, upper: 1 / 3 },
		});
		expect(
			decideComparison(
				{
					...MINIMUM,
					limit: { passes: 3_000_000_000_000_001, per: 9_000_000_000_000_002 },
				},
				{ ...NO_PIN, baseline: NONE, plugin: ONE },
			),
		).toMatchObject({ decision: 'failed' });
	});

	test('distinguishes insufficient improvement from an unattainable minimum', () => {
		expect.assertions(3);

		const missed = decideComparison(MINIMUM, { ...NO_PIN, baseline: TWO, plugin: TWO });
		expect(missed.decision).toBe('failed');
		expect(missed).not.toHaveProperty('reason');
		expect(decideComparison(MINIMUM, { ...NO_PIN, baseline: ALL, plugin: ALL })).toMatchObject({
			decision: 'unattainable',
			change: { lower: 0, upper: 0 },
			ceiling: 0,
		});
	});

	test('a negative minimum permits a bounded decrease without a Pin', () => {
		expect.assertions(2);
		const allowed = { ...MINIMUM, limit: { passes: -1, per: 3 } };
		expect(decideComparison(allowed, { ...NO_PIN, baseline: TWO, plugin: ONE })).toMatchObject({
			decision: 'passed',
		});
		expect(decideComparison(allowed, { ...NO_PIN, baseline: TWO, plugin: NONE })).toMatchObject(
			{
				decision: 'failed',
			},
		);
	});

	test('a rising Baseline can reduce Plugin Effect without reducing the Plugin pass rate', () => {
		expect.assertions(2);
		const evidence = {
			plugin: ALL,
			baseline: TWO,
			pinned: { plugin: { passes: 5, runs: 5 }, baseline: { passes: 1, runs: 5 } },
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

		const evidence = { plugin: ALL, baseline: TWO, pinned: { plugin: TWO, baseline: NONE } };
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
		const evidence = { plugin: NONE, baseline: ALL, pinned: { plugin: ALL, baseline: NONE } };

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
				pinned: { plugin: NONE, baseline: ALL },
			}),
		).toMatchObject({ decision: 'passed', change: { lower: 2, upper: 2 } });
	});

	test('requires only relevant evidence and never substitutes zero for a missing rate', () => {
		expect.assertions(6);
		const evidence = {
			plugin: ONE,
			baseline: NONE,
			pinned: { plugin: TWO, baseline: NO_RUNS },
		};
		expect(decideComparison(DROP, evidence)).toMatchObject({ decision: 'passed' });
		expect(decideComparison(EFFECT, evidence)).toMatchObject({
			decision: 'unresolved',
			reason: 'missing-pinned-baseline',
		});
		expect(
			decideComparison(DROP, {
				...evidence,
				pinned: { plugin: NO_RUNS, baseline: NO_RUNS },
			}),
		).toMatchObject({
			decision: 'unresolved',
			reason: 'missing-pinned-plugin',
		});
		expect(decideComparison(MINIMUM, { ...NO_PIN, plugin: ONE })).toMatchObject({
			decision: 'unresolved',
			reason: 'incomplete-baseline',
		});
		expect(decideComparison(DROP, NO_PIN)).toMatchObject({
			decision: 'unresolved',
			reason: 'incomplete-plugin',
		});
		expect(decideComparison({ ...EFFECT, limit: null }, NO_PIN)).toMatchObject({
			decision: 'cleared',
		});
	});
});

describe('comparison evidence', () => {
	const FRESH = { baseline: 1, plugin: 1 };
	const grade = {
		kind: 'assertion',
		rationale: '',
		id: MINIMUM.grader,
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
			cases: { refund: { runs: 3, total: 2, fresh: FRESH } },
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
			{
				decision: 'unresolved',
				reason: 'uncertain-reference',
				change: { lower: 0, upper: 0.5 },
			},
			{ decision: 'passed', change: { lower: 1 / 3, upper: 1 / 3 } },
			{ decision: 'passed', change: { lower: 0, upper: 0.5 } },
		]);
	});

	test('a Condition without a new Run did not change since the Pin', () => {
		expect.assertions(2);
		const failed = {
			...run,
			attempt: 2,
			graders: [{ ...grade, value: false }],
		} as const;
		const blocked = {
			...run,
			condition: 'baseline',
			graders: [{ ...grade, value: null }],
		} as const;
		const pin = {
			cases: { refund: { runs: 2, total: 1, fresh: { baseline: 0, plugin: 0 } } },
			graders: {
				refund: {
					// Every pinned Baseline Run was Blocked.
					baseline: [{ ...tally, runs: 2, passes: 0, total: 0, unavailable: 2 }],
					plugin: [{ ...tally, runs: 2, passes: 1, total: 1 }],
				},
			},
		};
		const input = { id: 'refund', requirements: [DROP, EFFECT], pin };
		const { comparisons } = caseEnforcement([], [failed, blocked], input);
		const same = { decision: 'passed', change: { lower: 0, upper: 0 } };
		expect(comparisons).toMatchObject([same, same]);

		// The interrupted Run could have been a new one.
		const interrupted = {
			...run,
			attempt: 3,
			status: 'interrupted',
			reason: 'stopped',
		} as const;
		const { comparisons: open } = caseEnforcement([], [interrupted], input);
		expect(open).toMatchObject([
			{ decision: 'unresolved', reason: 'uncertain-plugin' },
			{ decision: 'unresolved', reason: 'incomplete-baseline' },
		]);
	});

	test('carries unavailable results through a Pin', () => {
		expect.assertions(1);
		const pin = {
			cases: { refund: { runs: 3, total: 2, fresh: FRESH } },
			graders: {
				refund: {
					baseline: [{ ...tally, runs: 4 }],
					plugin: [{ ...tally, runs: 4, unavailable: 2 }],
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
			{
				decision: 'unresolved',
				reason: 'uncertain-reference',
				change: { lower: -0.5, upper: 0 },
			},
		]);
	});

	test('uses the most favorable Baseline to determine whether an improvement is attainable', () => {
		expect.assertions(2);
		expect(
			decideComparison(MINIMUM, { ...NO_PIN, plugin: ALL, baseline: { ...TWO, unknown: 1 } }),
		).toMatchObject({
			decision: 'unresolved',
			change: { lower: 0, upper: 1 / 3 },
		});
		expect(
			decideComparison(MINIMUM, {
				...NO_PIN,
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
			{
				case: 'refund',
				attempt: 1,
				condition: 'plugin',
				status: 'interrupted',
				reason: 'stopped',
			},
		] as const;
		const { comparisons: absent } = caseEnforcement([], interrupted, input);
		const { comparisons: unmatched } = caseEnforcement([], runs, {
			...input,
			pin: { cases: {} },
		});
		const { comparisons: missing } = caseEnforcement([], runs, {
			...input,
			pin: { cases: { refund: { runs: 2, total: 1, fresh: FRESH } } },
		});
		expect(absent).toMatchObject([{ reason: 'missing-pin' }]);
		expect(unmatched).toMatchObject([{ reason: 'unmatched-case' }]);
		expect(missing).toMatchObject([{ reason: 'missing-pinned-plugin' }]);
	});
});
