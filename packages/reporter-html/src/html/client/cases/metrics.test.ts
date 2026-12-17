import { describe, expect, test } from 'vitest';

import { comparisonOf, passSample, scoreSample } from './metrics.ts';

describe('case comparisons', () => {
	test('omits missing observations and keeps a measured zero', () => {
		expect.hasAssertions();
		const empty = passSample({ passes: 0, runs: 0 });
		expect(comparisonOf({ from: empty, to: scoreSample() })).toBeNull();
		expect(comparisonOf({ from: empty, to: scoreSample(0) })).toStrictEqual({
			text: '0%',
			title: 'Plugin 0%',
		});
		expect(comparisonOf({ from: passSample({ passes: 2, runs: 3 }), to: empty })).toStrictEqual(
			{ text: '2/3', title: 'Baseline 2/3' },
		);
	});

	test('keeps both sources in the description of a plain zero', () => {
		expect.hasAssertions();
		expect(
			comparisonOf({ from: scoreSample(0), to: scoreSample(1), historical: true }),
		).toStrictEqual({ text: '0', title: 'Pinned 0%, Current 100%' });
		expect(
			comparisonOf({
				from: passSample({ passes: 0, runs: 3 }),
				to: passSample({ passes: 3, runs: 3 }),
			}),
		).toStrictEqual({ text: '0', title: 'Baseline 0/3, Plugin 3/3' });
	});

	test('preserves partial credit, equal observations, and drops to zero', () => {
		expect.hasAssertions();
		for (const value of [0, 0.5, 1]) {
			const from = scoreSample(value);
			const to = scoreSample(0);
			expect(comparisonOf({ from, to })).toStrictEqual({ from, to });
		}
	});
});
