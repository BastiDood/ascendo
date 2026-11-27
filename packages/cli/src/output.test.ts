import { describe, expect, test } from 'vitest';

import { formatAttempts, formatDelta, formatRate } from './output.ts';

describe('rate format', () => {
	test('prints one decimal and keeps only exact rates at the ends', () => {
		expect.assertions(1);

		const rates = [0, 1 / 3000, 1 / 3, 2 / 3, 0.9996, 1].map(rate => formatRate(rate));

		expect(rates).toStrictEqual(['0.0%', '0.1%', '33.3%', '66.7%', '99.9%', '100.0%']);
	});

	test('signs a difference of rates and leaves a zero unsigned', () => {
		expect.assertions(1);

		const deltas = [-1 / 3, 0, 0.0004, 0.42, -0.9996, 1].map(delta => formatDelta(delta));

		expect(deltas).toStrictEqual(['-33.3%', '0.0%', '+0.1%', '+42.0%', '-99.9%', '+100.0%']);
	});
});

describe('attempt labels', () => {
	test('collapses consecutive attempts into ranges', () => {
		expect.assertions(1);

		expect(formatAttempts([1, 2, 3, 5, 7, 8])).toBe('#1-3, #5, #7-8');
	});
});
