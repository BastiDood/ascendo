import { describe, expect, test } from 'vitest';

import { axisOf } from './axis.ts';

describe(axisOf, () => {
	test('widens the range to round ticks of 1, 2, or 5 times a power of ten', () => {
		expect.assertions(3);

		const { ticks: rates } = axisOf({ min: 0, max: 0.33, count: 4, format: String });
		const { ticks: seconds } = axisOf({ min: 0, max: 146.8, count: 4, format: String });
		const { domain } = axisOf({ min: -0.58, max: 0.58, count: 4, format: String });

		expect(rates).toStrictEqual([0, 0.1, 0.2, 0.3, 0.4]);
		expect(seconds).toStrictEqual([0, 50, 100, 150]);
		expect(domain).toStrictEqual([-1, 1]);
	});

	test('spans 1 when every value is the same', () => {
		expect.assertions(1);

		const { domain } = axisOf({ min: 3, max: 3, count: 4, format: String });

		expect(domain).toStrictEqual([3, 4]);
	});
});
