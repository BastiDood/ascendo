import { expect, test } from 'vitest';

import { caseOf, judgeOf } from '#suite/discover/cases/case.fixture.ts';

import { Priorities } from './priority.ts';

test('ranks a message by the longest path to a Case that waits for it', () => {
	expect.assertions(3);

	const plain = caseOf();
	const judged = caseOf({ judges: [judgeOf('answer.md', { votes: 3 })] });
	const priorities = new Priorities(
		[
			{ path: [0], case: plain },
			{ path: [0, 1], case: plain },
			{ path: [0, 1, 2], case: judged },
			{ path: [0, 3], case: plain },
		],
		'first-then-parallel',
	);
	const all = new Set([0, 1, 2, 3]);
	// The judged message still waits for two dependent Votes.
	expect([0, 1, 2, 3].map(index => priorities.send(index, all))).toStrictEqual([5, 4, 3, 1]);
	expect(priorities.send(0, new Set([3]))).toBe(2);
	expect(priorities.after(2, all)).toBe(0);
});
