import { describe, expect, test } from 'vitest';

import { tQuantile } from './statistics.ts';

describe(tQuantile, () => {
	test('matches the tables in each branch of the closed form', () => {
		expect.assertions(3);

		expect(tQuantile(0.975, 1)).toBeCloseTo(12.7062, 3);
		expect(tQuantile(0.975, 5)).toBeCloseTo(2.5706, 3);
		expect(tQuantile(0.975, 10)).toBeCloseTo(2.2281, 3);
	});
});
