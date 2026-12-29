import { describe, expect, test } from 'vitest';

import { verdictOf } from './judge.ts';

describe(verdictOf, () => {
	test('only exhausted structured output permits a retry among error subtypes', () => {
		expect.assertions(2);
		expect(verdictOf({ subtype: 'error_max_structured_output_retries' })).toMatchObject({
			type: 'invalid_output',
			reason: 'structured_output_retries',
		});
		expect(verdictOf({ subtype: 'error_max_turns' })).toMatchObject({
			type: 'failure',
			reason: 'session_error',
		});
	});

	test('a refusal takes precedence over missing or present `structured_output`', () => {
		expect.assertions(3);
		const result = { subtype: 'success', is_error: true, result: 'Refused.' } as const;
		expect(verdictOf(result)).toMatchObject({ type: 'failure', reason: 'session_error' });
		expect(
			verdictOf({ ...result, structured_output: { verdict: 'PASS', rationale: 'Done.' } }),
		).toMatchObject({ type: 'failure', reason: 'session_error' });
		expect(verdictOf({ ...result, is_error: false })).toMatchObject({
			type: 'invalid_output',
			reason: 'missing_output',
		});
	});
});
