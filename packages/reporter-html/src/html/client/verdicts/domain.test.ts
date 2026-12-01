import { describe, expect, test } from 'vitest';

import { domainOf } from './domain.ts';

describe(domainOf, () => {
	test('rounds the largest bound up to a step of 25 points, and never below one step', () => {
		expect.assertions(3);

		expect(domainOf([-0.1, 0.42, 0.06])).toStrictEqual({ extent: 0.5 });
		expect(domainOf([-0.6, 0.2])).toStrictEqual({ extent: 0.75 });
		expect(domainOf([0.01])).toStrictEqual({ extent: 0.25 });
	});
});
