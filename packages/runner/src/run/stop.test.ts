import { AscendoError } from '@ascendo/core';
import { describe, expect, test } from 'vitest';

import { RateLimitedError, stopOf } from './stop.ts';

const RESETS = '2026-12-01T07:00:00Z';
const INTERRUPT = ['interrupt', new Error('The user pressed Ctrl+C.')] as const;
const FAILURE = ['failure', new AscendoError('Grader broke.')] as const;
const LIMITED = [
	'limited',
	new RateLimitedError({ limit: 'five_hour', resetsAt: RESETS }),
] as const;

const INTERRUPT_STOP = { reason: 'interrupt' };
const FAILURE_STOP = { reason: 'error', message: 'Grader broke.' };
const LIMIT_STOP = { reason: 'rate_limit', limit: 'five_hour', resetsAt: RESETS };

describe(stopOf, () => {
	test.for([
		{ order: [INTERRUPT, LIMITED], expected: INTERRUPT_STOP },
		{ order: [INTERRUPT, FAILURE], expected: INTERRUPT_STOP },
		{ order: [FAILURE, INTERRUPT], expected: FAILURE_STOP },
		{ order: [LIMITED, FAILURE], expected: LIMIT_STOP },
	] as const)(
		'the first reason wins under $order.0.0 before $order.1.0',
		({ order, expected }) => {
			expect.assertions(1);

			const interrupt = new AbortController();
			const failure = new AbortController();
			const limited = new AbortController();
			const signal = AbortSignal.any([interrupt.signal, failure.signal, limited.signal]);
			const controllers = { interrupt, failure, limited };
			for (const [party, reason] of order) controllers[party].abort(reason);
			expect(stopOf(signal, interrupt.signal)).toStrictEqual(expected);
		},
	);

	test('a harness that nothing stopped has no stop', () => {
		expect.assertions(1);

		const { signal } = new AbortController();
		expect(stopOf(signal, signal)).toBeUndefined();
	});
});
