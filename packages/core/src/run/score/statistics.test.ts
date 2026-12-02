import quantile from '@stdlib/stats-base-dists-t-quantile';
import { describe, expect, test } from 'vitest';

import { detectable, POWER } from './statistics.ts';

describe(detectable, () => {
	test('adds the quantile of the reported power to the half-width, so that the report states the power it computes', () => {
		expect.assertions(1);

		expect(detectable({ lower: -1, upper: 1 }, 0)).toBeCloseTo(
			1 + normal(POWER) / normal(0.975),
			9,
		);
	});
});

/** With this many degrees of freedom, the t quantile equals the normal quantile to 10 digits. */
function normal(probability: number) {
	return quantile(probability, 1e12);
}
