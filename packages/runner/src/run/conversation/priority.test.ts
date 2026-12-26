import { expect, test } from 'vitest';

import { caseOf, judgeOf } from '#suite/discover/cases/case.fixture.ts';

import { priorityOf } from './priority.ts';

test('an earlier message ranks above every later one', () => {
	expect.assertions(1);

	const evalCase = caseOf({ judges: [judgeOf('answer.md', { votes: 3 })] });
	const message = { case: evalCase, key: 'chain', settings: {} };
	const planned = { case: evalCase, messages: [message, message, message] } as const;
	// The last message still waits for two dependent Votes.
	expect([0, 1, 2].map(index => priorityOf(planned, index, 'first-then-parallel'))).toStrictEqual(
		[5, 4, 3],
	);
});
