import { describe, expect, test } from 'vitest';

import { votesOf } from './votes.ts';

describe(votesOf, () => {
	test('reads one vote per line in order', () => {
		expect.assertions(1);

		expect(votesOf('PASS: Names 4820.\nFAIL: Uses three sentences.')).toStrictEqual([
			{ verdict: 'PASS', rationale: 'Names 4820.' },
			{ verdict: 'FAIL', rationale: 'Uses three sentences.' },
		]);
	});

	test('keeps a reason that spans lines with its vote', () => {
		expect.assertions(1);

		expect(votesOf('FAIL: Misses the owner.\nIt names nobody.\nPASS: Short.')).toStrictEqual([
			{ verdict: 'FAIL', rationale: 'Misses the owner.\nIt names nobody.' },
			{ verdict: 'PASS', rationale: 'Short.' },
		]);
	});

	test('finds no votes in the rationale of another grader', () => {
		expect.assertions(2);

		expect(votesOf('No tool calls.')).toStrictEqual([]);
		expect(votesOf('Expected 2 files.\nPASS: looks fine')).toStrictEqual([]);
	});
});
