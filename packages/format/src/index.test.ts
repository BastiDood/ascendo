import { describe, expect, test } from 'vitest';

import {
	formatChange,
	formatDuration,
	formatPassCount,
	formatPassRateChange,
	formatRate,
	percentChangeSign,
} from './index.ts';

describe('percent format', () => {
	test('keeps the sign of a change consistent with the displayed precision', () => {
		expect.assertions(1);
		expect(
			[-0.00005, -0.00001, 0, 0.00001, 0.00005].map(delta => [
				formatPassRateChange(delta),
				percentChangeSign(delta),
			]),
		).toStrictEqual([
			['-0.01%', -1],
			['0.00%', 0],
			['0%', 0],
			['0.00%', 0],
			['+0.01%', 1],
		]);
	});

	test('distinguishes whole pass rate changes from rounded changes and missing values', () => {
		expect.assertions(4);
		expect(formatPassRateChange()).toBe('');
		expect(
			[0.01, 1 / 3, -0.25, 0, 0.99999, 1, -1].map(change => formatPassRateChange(change)),
		).toStrictEqual(['+1%', '+33.33%', '-25%', '0%', '+100.00%', '+100%', '-100%']);
		expect(formatPassCount({ passes: 0, runs: 3 })).toBe('0/3');
		expect(formatPassCount()).toBe('');
	});

	test('prints a whole percent bare and any other rate with 3 digits', () => {
		expect.assertions(1);

		const rates = [0, 1e-7, 1 / 3000, 0.0123, 0.09996, 1 / 3, 0.29, 0.5, 0.996, 0.99999, 1];

		expect(rates.map(rate => formatRate(rate))).toStrictEqual([
			'0%',
			'0.00%',
			'0.03%',
			'1.23%',
			'10.0%',
			'33.3%',
			'29%',
			'50%',
			'99.6%',
			'100.0%',
			'100%',
		]);
	});

	test('signs a difference of rates and leaves a zero unsigned', () => {
		expect.assertions(1);

		const deltas = [-1 / 3, 0, -0, 0.0004, 0.42, -0.996, 1];

		expect(deltas.map(delta => formatChange(delta))).toStrictEqual([
			'-33.3%',
			'0%',
			'0%',
			'+0.04%',
			'+42%',
			'-99.6%',
			'+100%',
		]);
	});
});

describe('duration format', () => {
	test('prints a duration in its two largest units', () => {
		expect.assertions(1);

		const durations = [45, 60, 72, 3599, 3600, 3725, 7260];

		expect(durations.map(seconds => formatDuration(seconds))).toStrictEqual([
			'45s',
			'1m',
			'1m 12s',
			'59m 59s',
			'1h',
			'1h 2m',
			'2h 1m',
		]);
	});
});
