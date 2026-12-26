import quantile from '@stdlib/stats-base-dists-t-quantile';
import { describe, expect, test } from 'vitest';

import { CONFIDENCE, detectable, POWER } from './statistics.ts';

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
