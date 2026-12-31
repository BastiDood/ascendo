import { AscendoError } from '@ascendo/core';
import { describe, expect, test } from 'vitest';

import { GraderError, JudgeError, stopOnFailure } from './conversation/grade/errors.ts';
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
	test('the first Grader Error stops dispatch while later failures complete the report', async () => {
		expect.assertions(4);
		const failure = new AbortController();
		const guard = stopOnFailure(failure, failure.signal);
		const context = {
			case: 'fruit',
			condition: 'plugin',
			reply: { kind: 'message', session: 'first' },
			kind: 'check',
		} as const;
		const first = new GraderError({ ...context, grader: 'color' }, {});
		const second = new GraderError({ ...context, grader: 'taste' }, {});
		const later = Promise.withResolvers<never>();
		const pending = guard(later.promise);
		await expect(guard(Promise.reject(first))).rejects.toBe(first);
		expect(failure.signal.aborted).toBe(true);
		later.reject(second);
		await expect(pending).rejects.toBe(second);
		const { signal } = new AbortController();
		expect(stopOf(failure.signal, signal)).toMatchObject({
			graderErrors: [first.diagnostic(), second.diagnostic()],
		});
	});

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

	test('preserves each Grader and the failed Vote when several Graders throw', () => {
		expect.assertions(1);
		const run = {
			case: 'fruit',
			condition: 'plugin',
			reply: { kind: 'run', attempt: 2 },
		} as const;
		const check = { ...run, kind: 'check', grader: 'color' } as const;
		const judge = { ...run, kind: 'judge', grader: 'taste' } as const;
		const vote = { judge: 'taste', vote: 3, retry: 1 };
		const session = { outcome: 'error_max_turns', errors: ['Turn limit.'] };
		const cause = new JudgeError(vote, { reason: 'session_error', session });
		const error = new AggregateError(
			[
				new GraderError(check, { cause: new Error('Check failed.') }),
				new GraderError(judge, { cause }),
			],
			'Two Graders failed.',
		);
		const { signal } = new AbortController();
		const stop = stopOf(AbortSignal.abort(error), signal);
		expect(stop).toMatchObject({
			reason: 'error',
			graderErrors: [
				check,
				{ ...judge, vote: { ...vote, reason: 'session_error', ...session } },
			],
		});
	});

	test('a harness that nothing stopped has no stop', () => {
		expect.assertions(1);

		const { signal } = new AbortController();
		expect(stopOf(signal, signal)).toBeUndefined();
	});
});
