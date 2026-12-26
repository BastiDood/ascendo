import { describe, expect, test } from 'vitest';

import { linkAttempts } from './link.ts';

describe(linkAttempts, () => {
	test('each first Session gives one Attempt with every message that follows it', () => {
		expect.assertions(1);

		const attempts = linkAttempts([
			[session('a1'), session('a2'), session('a3')],
			[session('b1', 'a1'), session('b2', 'a2')],
			[session('c2', 'b2')],
		]);

		expect(idsOf(attempts)).toStrictEqual([['a1', 'b1'], ['a2', 'b2', 'c2'], ['a3']]);
	});

	test('the earliest continuation counts even when a later one got further', () => {
		expect.assertions(1);

		// A Grader blocked `b1`. Another Git branch lacked it, sent the message again, and went on.
		const attempts = linkAttempts([
			[session('a1')],
			[session('b1', 'a1'), session('b2', 'a1')],
			[session('c2', 'b2')],
		]);

		expect(idsOf(attempts)).toStrictEqual([['a1', 'b1']]);
	});

	test('a Session whose earlier message no longer counts belongs to no Attempt', () => {
		expect.assertions(1);

		const attempts = linkAttempts([[session('a2')], [session('b1', 'a1')]]);
		expect(idsOf(attempts)).toStrictEqual([['a2']]);
	});
});

function session(id: string, continues?: string) {
	return { id, session: typeof continues === 'undefined' ? {} : { continues } };
}

function idsOf(attempts: Iterable<readonly { readonly id: string }[]>) {
	return Array.from(attempts, sessions => sessions.map(({ id }) => id));
}
