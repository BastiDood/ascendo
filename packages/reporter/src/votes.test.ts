import { expect, test } from 'vitest';

import { tally } from './schema.ts';

test.for([
	{ votes: [true, null, true], result: true },
	{ votes: [false, null, false], result: false },
	{ votes: [true, null, false], result: null },
	{ votes: [true, null], result: null },
	{ votes: [false, null], result: false },
	{ votes: [true, false], result: false },
	{ votes: [null], result: null },
])('a strict majority over $votes gives $result', ({ votes, result }) => {
	expect.assertions(1);
	expect(tally(votes.map(value => ({ value })))).toBe(result);
});
