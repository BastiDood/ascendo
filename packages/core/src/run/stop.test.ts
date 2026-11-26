import { describe, expect, test } from 'vitest';

import { AscendoError } from '#errors.ts';

import { RateLimitedError, stopOf } from './stop.ts';

const { signal: running } = new AbortController();

describe(stopOf, () => {
	test('names an interrupt', () => {
		expect.assertions(1);

		expect(stopOf(aborted('interrupt'), running)).toStrictEqual({
			reason: 'interrupt',
		});
	});

	test('a failure wins over a later interrupt and names its message', () => {
		expect.assertions(1);

		const failure = new AscendoError('Grader broke.');

		expect(stopOf(aborted('interrupt'), aborted(failure))).toStrictEqual({
			reason: 'error',
			message: 'Grader broke.',
		});
	});

	test('a rate limit names the limit and when it resets', () => {
		expect.assertions(1);

		const limited = new RateLimitedError({
			status: 'rejected',
			rateLimitType: 'five_hour',
			resetsAt: 1_796_108_400,
		});

		expect(stopOf(running, aborted(limited))).toStrictEqual({
			reason: 'rate_limit',
			limit: 'five_hour',
			resetsAt: '2026-12-01T07:00:00Z',
		});
	});

	test('an invocation that nothing stopped has no stop', () => {
		expect.assertions(1);

		expect(stopOf(running, running)).toBeUndefined();
	});
});

function aborted(reason: unknown) {
	const controller = new AbortController();
	controller.abort(reason);
	return controller.signal;
}
