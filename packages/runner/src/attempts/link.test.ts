import { describe, expect, test } from 'vitest';

import { linkAttempts, repliesTo, type Attempt } from './link.ts';

interface StoredSession {
	readonly id: string;
	readonly session: { readonly continues?: string };
}

describe(linkAttempts, () => {
	test('one Attempt holds the replies to every Case that follows the same reply', () => {
		expect.assertions(1);
		const attempts = linkAttempts([
			{ path: [0], sessions: [session('a1'), session('a2')] },
			{ path: [0, 1], sessions: [session('b1', 'a1'), session('b2', 'a2')] },
			{ path: [0, 2], sessions: [session('c1', 'a1')] },
			{ path: [0, 1, 3], sessions: [session('d2', 'b2')] },
		]);
		expect(idsOf(attempts)).toStrictEqual([
			{ 0: 'a1', 1: 'b1', 2: 'c1' },
			{ 0: 'a2', 1: 'b2', 3: 'd2' },
		]);
	});

	test('the earliest continuation counts even when a later one got further', () => {
		expect.assertions(1);
		// A Grader blocked `b1`. Another Git branch lacked it, sent the message again, and went on.
		const attempts = linkAttempts([
			{ path: [0], sessions: [session('a1')] },
			{ path: [0, 1], sessions: [session('b1', 'a1'), session('b2', 'a1')] },
			{ path: [0, 1, 2], sessions: [session('c2', 'b2')] },
		]);
		expect(idsOf(attempts)).toStrictEqual([{ 0: 'a1', 1: 'b1' }]);
	});

	test('a Session whose earlier message no longer counts belongs to no Attempt', () => {
		expect.assertions(1);
		const attempts = linkAttempts([
			{ path: [0], sessions: [session('a2')] },
			{ path: [0, 1], sessions: [session('b1', 'a1')] },
		]);
		expect(idsOf(attempts)).toStrictEqual([{ 0: 'a2' }]);
	});
});

test('the replies on the way to a Case end at the first missing one', () => {
	expect.assertions(1);
	const attempt = new Map([
		[0, 'ask'],
		[2, 'other'],
		[3, 'later'],
	]);
	expect(repliesTo(attempt, [0, 1, 3])).toStrictEqual(['ask']);
});

function session(id: string, continues?: string): StoredSession {
	return { id, session: typeof continues === 'undefined' ? {} : { continues } };
}

function idsOf(attempts: readonly Attempt<StoredSession>[]) {
	return attempts.map(attempt =>
		Object.fromEntries(attempt.entries().map(([index, { id }]) => [index, id])),
	);
}
