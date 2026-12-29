import { describe, expect, test } from 'vitest';

import { formatMixedRate } from './reliability-rates.ts';

describe('the Mixed Reliability readout', () => {
	test('prints zero for equal rates and preserves a positive gap below the display precision', () => {
		expect.assertions(2);
		expect(formatMixedRate(0.5, 0.5)).toBe('0%');
		expect(formatMixedRate(0.5, 0.49999999)).toBe('<0.01%');
	});

	test('measures the chance of Mixed by subtracting All Pass from Any Pass', () => {
		expect.assertions(1);
		expect(formatMixedRate(0.75, 0.25)).toBe('50%');
	});
});
