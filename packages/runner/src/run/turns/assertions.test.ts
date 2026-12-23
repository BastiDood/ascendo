import { expect, test } from 'vitest';

import { evaluateAssertions } from './assertions.ts';

test.for([
	{ value: null, result: 'UNAVAILABLE' },
	{ value: false, result: 'FAIL' },
] as const)('$result blocks continuation even when another check passes', ({ value, result }) => {
	expect.assertions(1);
	expect(
		evaluateAssertions(
			[
				{
					kind: 'check',
					id: 'scope.ts',
					score: 0,
					value,
					reused: false,
					rationale: 'Missing scope',
				},
				{ kind: 'check', id: 'ask.ts', value: true, score: 1, reused: true },
			],
			[],
		),
	).toStrictEqual({
		valid: false,
		checks: [
			{ id: 'ask.ts', result: 'PASS' },
			{ id: 'scope.ts', result, rationale: 'Missing scope' },
		],
	});
});

test('a Grader failure preserves the successful Votes', () => {
	expect.assertions(1);
	const votes = [{ verdict: 'PASS', rationale: 'Asked first' }] as const;
	expect(
		evaluateAssertions(
			[{ kind: 'judge', id: 'ask.md', score: 1, reused: true, votes }],
			[{ grader: 'scope.ts' }],
		),
	).toStrictEqual({
		valid: false,
		checks: [
			{ id: 'ask.md', result: 'PASS', votes },
			{
				id: 'scope.ts',
				result: 'ERROR',
				rationale: 'The Grader could not evaluate this Recording.',
			},
		],
	});
});

test('a complete pass permits continuation', () => {
	expect.assertions(1);
	const { valid } = evaluateAssertions(
		[{ kind: 'check', id: 'ask.ts', value: true, score: 1, reused: false }],
		[],
	);
	expect(valid).toBe(true);
});
