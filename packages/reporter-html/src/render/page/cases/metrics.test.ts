import { describe, expect, test } from 'vitest';

import { comparisonOf, passBounds, passSample, scoreSample } from './metrics.ts';

describe('case comparisons', () => {
	test('omits missing observations and keeps a measured zero', () => {
		expect.hasAssertions();
		const empty = passSample({ passes: 0, runs: 0 });
		expect(comparisonOf({ from: empty, to: scoreSample() })).toBeNull();
		expect(comparisonOf({ from: empty, to: scoreSample(0) })).toStrictEqual({
			onlyTo: true,
			text: '0%',
			title: 'Plugin 0%',
		});
		expect(comparisonOf({ from: passSample({ passes: 2, runs: 3 }), to: empty })).toStrictEqual(
			{ onlyTo: false, text: '2/3', title: 'Baseline 2/3' },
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

	test('the Pass Rate stays compact when the range spans all Counted Runs', () => {
		expect.assertions(3);
		const partial = { passes: 2, runs: 8, unavailable: 3 };
		const unknown = { passes: 0, runs: 3, unavailable: 3 };
		expect(passSample(partial)).toStrictEqual({ value: 0.25, text: '2/8' });
		expect(passBounds(partial, unknown)).toStrictEqual([
			{ label: 'Baseline', lower: '2/8', upper: '5/8' },
			{ label: 'Plugin', lower: '0/3', upper: '3/3' },
		]);
		expect(passBounds({ passes: 0, runs: 3 }, { passes: 3, runs: 3 })).toBeNull();
	});

	test('pin comparisons label a single uncertain observation by its source', () => {
		expect.assertions(1);
		expect(
			passBounds({ passes: 1, runs: 3, unavailable: 1 }, { passes: 0, runs: 0 }, true),
		).toStrictEqual([{ label: 'Pinned', lower: '1/3', upper: '2/3' }]);
	});
});
