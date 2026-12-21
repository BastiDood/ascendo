import { describe, expect, test } from 'vitest';

import {
	finishAssertions,
	type AssertionResult,
	InvalidRecordingError,
} from './assertions.ts';

describe(finishAssertions, () => {
	const check = { id: 'consent.ts', reused: false, score: 1 };

	test('partial credit blocks continuation even when another check passes', () => {
		expect.assertions(2);
		const row: AssertionResult = {
			turn: 'setup/ask',
			condition: 'plugin',
			generation: 1,
			checks: [],
			blocked: [],
		};
		expect(() =>
			finishAssertions(row, [
				check,
				{ ...check, id: 'scope.ts', score: 0.9, rationale: 'Missing scope' },
			]),
		).toThrow(InvalidRecordingError);
		expect(row.checks).toStrictEqual([
			{ id: 'consent.ts', result: 'PASS' },
			{ id: 'scope.ts', result: 'FAIL', rationale: 'Missing scope' },
		]);
	});

	test('a passing check cannot override an assertion error', () => {
		expect.assertions(1);
		const row: AssertionResult = {
			turn: 'setup/ask',
			condition: 'plugin',
			generation: 1,
			checks: [{ id: 'scope.ts', result: 'ERROR' }],
			blocked: [],
		};
		expect(() => finishAssertions(row, [check])).toThrow(InvalidRecordingError);
	});
});
