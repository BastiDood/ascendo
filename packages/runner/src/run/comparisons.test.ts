import { describe, expect, test } from 'vitest';

import { compareRequirements, decideComparison } from './comparisons.ts';
import { summarize } from './score/index.ts';

const third = { passes: 1, per: 3 };
const minimum = {
	grader: 'refund.ts',
	source: '+config.ts',
	policy: 'minPassRateChange',
	limit: third,
} as const;
const drop = { ...minimum, policy: 'maxPassRateDrop' } as const;
const effect = { ...minimum, policy: 'maxEffectDrop' } as const;
const none = { passes: 0, runs: 3 };
const one = { passes: 1, runs: 3 };
const two = { passes: 2, runs: 3 };
const all = { passes: 3, runs: 3 };

describe(decideComparison, () => {
	test('compares exact fractions even when subtraction rounds across the boundary', () => {
		expect.assertions(3);

		expect(decideComparison(drop, { plugin: two, pinnedPlugin: all })).toMatchObject({
			decision: 'passed',
			change: -1 / 3,
		});
		expect(decideComparison(minimum, { baseline: two, plugin: all })).toMatchObject({
			decision: 'passed',
			change: 1 / 3,
		});
		expect(
			decideComparison(
				{
					...minimum,
					limit: { passes: 3_000_000_000_000_001, per: 9_000_000_000_000_002 },
				},
				{ baseline: none, plugin: one },
			),
		).toMatchObject({ decision: 'failed' });
	});

	test('distinguishes insufficient improvement from an unattainable minimum', () => {
		expect.assertions(3);

		const missed = decideComparison(minimum, { baseline: two, plugin: two });
		expect(missed.decision).toBe('failed');
		expect(missed).not.toHaveProperty('reason');
		expect(decideComparison(minimum, { baseline: all, plugin: all })).toMatchObject({
			decision: 'failed',
			change: 0,
			reason: 'unattainable',
			ceiling: 0,
		});
	});

	test('a negative minimum permits a bounded decrease without a Pin', () => {
		expect.assertions(2);
		const allowed = { ...minimum, limit: { passes: -1, per: 3 } };
		expect(decideComparison(allowed, { baseline: two, plugin: one })).toMatchObject({
			decision: 'passed',
		});
		expect(decideComparison(allowed, { baseline: two, plugin: none })).toMatchObject({
			decision: 'failed',
		});
	});

	test('a rising Baseline can reduce Plugin Effect without reducing the Plugin pass rate', () => {
		expect.assertions(2);
		const evidence = {
			plugin: all,
			baseline: two,
			pinnedPlugin: { passes: 5, runs: 5 },
			pinnedBaseline: { passes: 1, runs: 5 },
		};

		expect(decideComparison(drop, evidence)).toMatchObject({ decision: 'passed', change: 0 });
		expect(decideComparison(effect, evidence)).toMatchObject({
			decision: 'failed',
			change: -7 / 15,
			reason: 'unattainable',
			ceiling: -7 / 15,
		});
	});

	test('allows equality at the ceiling in Changes Since Pin', () => {
		expect.assertions(2);

		const evidence = { plugin: all, baseline: two, pinnedPlugin: two, pinnedBaseline: none };
		expect(decideComparison(effect, evidence)).toStrictEqual({
			...effect,
			decision: 'passed',
			change: -1 / 3,
		});
		expect(decideComparison(effect, { ...evidence, plugin: two })).toStrictEqual({
			...effect,
			decision: 'failed',
			change: -2 / 3,
		});
	});

	test('uses the entire range of signed effects including a reversal of both Conditions', () => {
		expect.assertions(3);
		const evidence = { plugin: none, baseline: all, pinnedPlugin: all, pinnedBaseline: none };

		expect(decideComparison(effect, evidence)).toMatchObject({
			decision: 'failed',
			change: -2,
		});
		expect(
			decideComparison({ ...effect, limit: { passes: 2, per: 1 } }, evidence),
		).toMatchObject({ decision: 'passed' });
		expect(
			decideComparison(effect, {
				plugin: all,
				baseline: none,
				pinnedPlugin: none,
				pinnedBaseline: all,
			}),
		).toMatchObject({ decision: 'passed', change: 2 });
	});

	test('requires only relevant evidence and never substitutes zero for a missing rate', () => {
		expect.assertions(6);
		const evidence = { plugin: one, pinnedPlugin: two, baseline: none };
		expect(decideComparison(drop, evidence)).toMatchObject({ decision: 'passed' });
		expect(decideComparison(effect, evidence)).toMatchObject({
			decision: 'unresolved',
			reason: 'missing-pinned-baseline',
		});
		expect(decideComparison(drop, { plugin: one })).toMatchObject({
			decision: 'unresolved',
			reason: 'missing-pinned-plugin',
		});
		expect(decideComparison(minimum, { plugin: one })).toMatchObject({
			decision: 'unresolved',
			reason: 'incomplete-baseline',
		});
		expect(decideComparison(drop, { plugin: { passes: 0, runs: 0 } })).toMatchObject({
			decision: 'unresolved',
			reason: 'incomplete-plugin',
		});
		expect(decideComparison({ ...effect, limit: null }, {})).toMatchObject({
			decision: 'cleared',
		});
	});
});

describe(compareRequirements, () => {
	const summary = summarize([1]);
	const condition = {
		summary: { ...summary, finished: 1 },
		graders: [{ id: minimum.grader, summary }],
	};
	const entry = { id: 'refund', baseline: condition, plugin: condition };
	const runs = [
		{ condition: 'baseline', status: 'completed' },
		{ condition: 'plugin', status: 'completed' },
	] as const;

	test('only policies that use the Baseline require all its Runs to complete', () => {
		expect.assertions(1);
		const tally = { id: minimum.grader, passes: 2, runs: 3, total: 2 };
		const pin = {
			cases: { refund: { runs: 3, total: 2 } },
			graders: { refund: { baseline: [tally], plugin: [tally] } },
		};

		expect(
			compareRequirements(
				[minimum, drop, effect],
				entry,
				[...runs, { condition: 'baseline', status: 'errored' }],
				pin,
			),
		).toMatchObject([
			{ decision: 'unresolved', reason: 'incomplete-baseline' },
			{ decision: 'passed', change: 1 / 3 },
			{ decision: 'unresolved', reason: 'incomplete-baseline' },
		]);
	});

	test('distinguishes an absent Pin from an unmatched Case and a missing tally', () => {
		expect.assertions(3);

		expect(compareRequirements([drop], entry, runs, void 0)).toMatchObject([
			{ reason: 'missing-pin' },
		]);
		expect(compareRequirements([drop], entry, runs, { cases: {} })).toMatchObject([
			{ reason: 'unmatched-case' },
		]);
		expect(
			compareRequirements([drop], entry, runs, { cases: { refund: { runs: 2, total: 1 } } }),
		).toMatchObject([{ reason: 'missing-pinned-plugin' }]);
	});
});
