import { expect, test } from 'vitest';

import { isBlocked } from './outcome.ts';

test('only a full score of every blocking Grader lets the next message follow', () => {
	expect.assertions(3);
	expect(isBlocked([1, 0.9])).toBe(true);
	expect(isBlocked([1, 1])).toBe(false);
	expect(isBlocked([])).toBe(false);
});
