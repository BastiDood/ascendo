import { expect, test } from 'vitest';

import { needsSession } from './pending.ts';

test('a missing Recording or a gap in the First Wave requires a Session', () => {
	expect.assertions(3);
	expect(needsSession(void 0)).toBe(true);
	expect(needsSession(new Set([1, 3, 4]))).toBe(true);
	expect(needsSession(new Set([1, 2, 3]))).toBe(false);
});

test('a stored plan requires the Attempts of its Second Wave', () => {
	expect.assertions(2);
	expect(needsSession(new Set([1, 2, 3, 5]), 5)).toBe(true);
	expect(needsSession(new Set([1, 2, 3, 4, 5]), 5)).toBe(false);
});
