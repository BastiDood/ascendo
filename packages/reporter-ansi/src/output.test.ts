import { describe, expect, test } from 'vitest';

import { formatAttempts, waveLines } from './output.ts';

const sizing = { firstWave: 3, maxRuns: 10, target: 0.1 };

describe(waveLines, () => {
	test('separates precision from guidance and omits the stop code', () => {
		expect.assertions(1);
		expect(
			waveLines(
				{ mode: 'full', sizing, power: 0.8 },
				{
					waves: { runs: 10, reason: 'needs-cases' },
					detectable: 0.232,
				},
			),
		).toStrictEqual([
			'Estimated Detectable Effect 23.2% \u00B7 Target 10% at 80% power',
			'10 runs per case \u00B7 Add cases with independent starts to reach the target.',
		]);
	});

	test('distinguishes the Wave target from the detectable effect for shared starts', () => {
		expect.assertions(1);

		expect(
			waveLines(
				{ mode: 'full', sizing: { ...sizing, maxRuns: 5 }, power: 0.8 },
				{
					waves: { runs: 5, reason: 'needs-cases' },
					detectable: 0.06,
					recordings: { cases: 240, roots: 120, largest: 2 },
				},
			),
		).toStrictEqual([
			'Estimated Detectable Effect 6%',
			'Wave Target 10% at 80% power \u00B7 Planning also checks the spread across individual cases.',
			'5 runs per case \u00B7 Add cases with independent starts to reach the target.',
		]);
	});

	test('distinguishes the first Wave from an exhausted full budget', () => {
		expect.assertions(2);
		const stop = { waves: { runs: 3, reason: 'max-runs', needed: 7 } } as const;
		expect(waveLines({ mode: 'lite', sizing, power: 0.8 }, stop).at(-1)).toContain(
			'`asc run full`',
		);
		expect(waveLines({ mode: 'full', sizing, power: 0.8 }, stop).at(-1)).toContain(
			'`maxRuns` to about 7',
		);
	});
});

describe('attempt labels', () => {
	test('collapses consecutive attempts into ranges', () => {
		expect.assertions(1);

		expect(formatAttempts([1, 2, 3, 5, 7, 8])).toBe('#1-3 #5 #7-8');
	});
});
