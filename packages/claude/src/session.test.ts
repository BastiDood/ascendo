import { describe, expect, test } from 'vitest';

import { rateLimitOf } from './session.ts';

describe(rateLimitOf, () => {
	test('names the limit and turns the reset from epoch seconds into an instant', () => {
		expect.assertions(1);

		expect(
			rateLimitOf({
				status: 'rejected',
				rateLimitType: 'five_hour',
				resetsAt: 1_796_108_400,
			}),
		).toStrictEqual({ limit: 'five_hour', resetsAt: '2026-12-01T07:00:00Z' });
	});

	test('leaves out what the SDK does not report', () => {
		expect.assertions(1);

		expect(rateLimitOf({ status: 'rejected' })).toStrictEqual({});
	});
});
