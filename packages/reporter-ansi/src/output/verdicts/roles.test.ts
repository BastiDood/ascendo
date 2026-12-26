import { describe, expect, test } from 'vitest';

import { waveLines } from './roles.ts';

const SIZING = { firstWave: 3, maxRuns: 10, target: 0.1 };

describe(waveLines, () => {
	test('separates precision from guidance and omits the stop code', () => {
		expect.assertions(1);
		expect(
			waveLines(
				{ mode: 'full', sizing: SIZING, power: 0.8 },
				{
					waves: { runs: 10, reason: 'needs-cases' },
					measured: { detectable: 0.232 },
				},
			),
		).toStrictEqual([
			'Estimated Detectable Effect 23.2% \u00B7 Target 10% at 80% power',
			'10 runs per case \u00B7 Add distinct cases to reach the target.',
		]);
	});

	test('distinguishes the first Wave from an exhausted full budget', () => {
		expect.assertions(2);
		const stop = { waves: { runs: 3, reason: 'max-runs', needed: 7 } } as const;
		expect(waveLines({ mode: 'lite', sizing: SIZING, power: 0.8 }, stop).at(-1)).toContain(
			'`asc run full`',
		);
		expect(waveLines({ mode: 'full', sizing: SIZING, power: 0.8 }, stop).at(-1)).toContain(
			'`maxRuns` to about 7',
		);
	});
});
