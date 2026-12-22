import { describe, expect, test } from 'vitest';

import { GraderError, withFailure } from './index.ts';

const FAILURE = { case: 'fruits', condition: 'plugin', attempt: 1, grader: 'ripe' } as const;

describe(withFailure, () => {
	test('keeps the cause of a failure that lands after a stop', async () => {
		expect.assertions(2);

		const cause = new Error('The judge returned no verdict.');
		const failed = withFailure(
			FAILURE,
			async () => await Promise.reject(cause),
			AbortSignal.abort(new Error('Stopped.')),
		);
		await expect(failed).rejects.toBeInstanceOf(GraderError);
		await expect(failed).rejects.toMatchObject({ grader: 'ripe', cause });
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
