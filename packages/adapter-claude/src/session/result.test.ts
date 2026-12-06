import { describe, expect, test } from 'vitest';

import { errorsOfFailure, rateLimitOf } from './result.ts';

describe(errorsOfFailure, () => {
	test('names each action that auto mode could not check instead of the final text', () => {
		expect.assertions(1);

		expect(
			errorsOfFailure({
				result: 'I could not finish.',
				permission_denials: [
					{
						tool_name: 'Bash',
						tool_use_id: 'a',
						tool_input: {},
						auto_mode_unchecked: 'no_verdict',
					},
					{ tool_name: 'Write', tool_use_id: 'b', tool_input: {} },
					{
						tool_name: 'Edit',
						tool_use_id: 'c',
						tool_input: {},
						auto_mode_unchecked: 'no_check_in_session',
					},
				],
			}),
		).toStrictEqual([
			'Auto mode could not check `Bash` (no_verdict).',
			'Auto mode could not check `Edit` (no_check_in_session).',
		]);
	});

	test('keeps the error text when every action was checked', () => {
		expect.assertions(1);

		expect(
			errorsOfFailure({
				result: 'API Error: 500',
				permission_denials: [{ tool_name: 'Write', tool_use_id: 'b', tool_input: {} }],
			}),
		).toStrictEqual(['API Error: 500']);
	});
});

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
