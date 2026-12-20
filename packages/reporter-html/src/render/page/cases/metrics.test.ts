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

	test('keeps both observations for a change from zero to full credit', () => {
		expect.assertions(2);
		expect(
			comparisonOf({ from: scoreSample(0), to: scoreSample(1), historical: true }),
		).toStrictEqual({
			from: { text: '0%', value: 0 },
			to: { text: '100%', value: 1 },
		});
		expect(
			comparisonOf({
				from: passSample({ passes: 0, runs: 3 }),
				to: passSample({ passes: 3, runs: 3 }),
			}),
		).toStrictEqual({
			from: { text: '0/3', value: 0 },
			to: { text: '3/3', value: 1 },
		});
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
