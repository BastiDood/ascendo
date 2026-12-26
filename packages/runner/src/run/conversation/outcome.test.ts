import { expect, test } from 'vitest';

import { endOf } from './outcome.ts';

test('one Grader below a full score blocks the next message', () => {
	expect.assertions(3);
	expect(endOf({ entry: { completed: true }, checks: [{ score: 1 }, { score: 0.9 }] })).toBe(
		'blocked',
	);
	expect(endOf({ entry: { completed: true }, checks: [{ score: 1 }] })).toBe('answered');
	expect(endOf({ entry: { completed: true }, checks: [] })).toBe('answered');
});

test('an errored Session never counts as blocked', () => {
	expect.assertions(1);
	expect(endOf({ entry: { completed: false }, checks: [{ score: 0 }] })).toBe('errored');
});
