import { describe, expect, test } from 'vitest';

import { GraderError, withFailure } from './errors.ts';

const FAILURE = {
	kind: 'check',
	case: 'fruits',
	condition: 'plugin',
	reply: { kind: 'run', attempt: 1 },
	grader: 'ripe',
} as const;

describe(withFailure, () => {
	test('keeps the cause of a failure that lands after a stop', async () => {
		expect.assertions(2);

		const cause = new Error('The check threw.');
		const failed = withFailure(
			FAILURE,
			async () => await Promise.reject(cause),
			AbortSignal.abort(new Error('Stopped.')),
		);
		await expect(failed).rejects.toBeInstanceOf(GraderError);
		await expect(failed).rejects.toMatchObject({ kind: 'check', grader: 'ripe', cause });
	});

	test('names the Session of a reply to an earlier message', () => {
		expect.assertions(1);

		const { message } = new GraderError(
			{ ...FAILURE, reply: { kind: 'message', session: 'a1' } },
			{},
		);
		expect(message).toBe(
			'Code Grader `ripe` failed in case `fruits` for session `a1` of the `plugin` condition.',
		);
	});

	test('passes the reason of a stop on', async () => {
		expect.assertions(1);

		const reason = new Error('Stopped.');
		await expect(
			withFailure(
				FAILURE,
				async () => await Promise.reject(reason),
				AbortSignal.abort(reason),
			),
		).rejects.toBe(reason);
	});
});
