import quantile from '@stdlib/stats-base-dists-t-quantile';
import { describe, expect, test } from 'vitest';

import { CONFIDENCE, detectable, POWER, startInterval } from './statistics.ts';

describe(detectable, () => {
	test('adds the quantile of the reported power to the half-width of the reported confidence, so that the report states what it computes', () => {
		expect.assertions(1);

		expect(detectable({ lower: -1, upper: 1 }, 0)).toBeCloseTo(
			1 + normal(POWER) / normal(1 - (1 - CONFIDENCE) / 2),
			9,
		);
	});
});

/** With this many degrees of freedom, the t quantile equals the normal quantile to 10 digits. */
function normal(probability: number) {
	return quantile(probability, 1e12);
}

describe(startInterval, () => {
	test('one complete loss leaves the larger scales available for unequal starts', () => {
		expect.assertions(3);
		// One pair loses completely. Each of the other 35 standalone Cases gains one.
		// At scale four the product is (1 - 2/4) * (1 + 1/4)^35. Its tail share is 1/240.
		const sums = [-2, ...Array.from({ length: 35 }, () => 1)];
		const { lower, upper } = startInterval(sums, 2, 37);
		const product = 0.5 * 1.25 ** 35;
		expect(lower).toBeCloseTo(((36 * 4) / 37) * ((product / 240) ** (1 / 36) - 1), 10);
		expect(upper).toBe(1);
		const { lower: reversed } = startInterval(sums.toReversed(), 2, 37);
		expect(reversed).toBeCloseTo(lower, 12);
	});

	test('a complete gain at every start stays finite when the direct product overflows', () => {
		expect.assertions(2);
		const sums = Array.from({ length: 2048 }, () => 2);
		const { lower, upper } = startInterval(sums, 2, 4096);
		expect(lower).toBeCloseTo(2 * (1 / 80) ** (1 / 2048) - 1, 10);
		expect(upper).toBe(1);
	});
});
