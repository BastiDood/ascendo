import { describe, expect, test } from 'vitest';

import { domainOf, positionOf } from './domain.ts';

describe(domainOf, () => {
	test('rounds the largest bound up to a step of 25 points, and never below one step', () => {
		expect.assertions(3);

		expect(domainOf([-0.1, 0.42, 0.06])).toStrictEqual({ extent: 0.5 });
		expect(domainOf([-0.6, 0.2])).toStrictEqual({ extent: 0.75 });
		expect(domainOf([0.01])).toStrictEqual({ extent: 0.25 });
	});
});

describe(positionOf, () => {
	test('puts no change in the middle and holds a value beyond the axis at its end', () => {
		expect.assertions(4);

		const domain = { extent: 0.5 };

		expect(positionOf(domain, 0)).toBe('50%');
		expect(positionOf(domain, 0.25)).toBe('75%');
		expect(positionOf(domain, -0.5)).toBe('0%');
		expect(positionOf(domain, 0.9)).toBe('100%');
	});
});
