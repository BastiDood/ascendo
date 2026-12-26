import type { Writable } from 'type-fest';
import { describe, expect, test } from 'vitest';

import type { StoredEntry } from '#run/store.ts';

import { StoredAttempts, type MessageSessions } from './index.ts';

const FILE = 'probe:file:notes.md';
const T1 = '2026-01-01T00:00:01Z';
const T2 = '2026-01-01T00:00:02Z';
const DIGESTS = new Map([[FILE, 'new']]);

test('an edit that one reply observed drops that message of every Attempt but no earlier one', () => {
	expect.assertions(1);

	const runs = storedOf([
		chainOf(session('a1', 'old'), session('a2', 'old')),
		chainOf(
			session('b1', 'old', { after: 'a1', reads: true }),
			session('b2', 'old', { after: 'a2' }),
		),
	]);

	expect(idsOf(runs)).toStrictEqual([['a1'], ['a2']]);
});

test('a new Session that reads an edited file drops the older Attempts that skipped it', () => {
	expect.assertions(2);

	const runs = storedOf([chainOf(...['a1', 'a2', 'a3'].map(id => session(id, 'old')))]);
	expect(idsOf(runs)).toStrictEqual([['a1'], ['a2'], ['a3']]);
	runs.add(0, session('b1', 'new', { reads: true }));
	expect(idsOf(runs)).toStrictEqual([['b1']]);
});

test('the Attempts have the same order whatever Store their Sessions come from', () => {
	expect.assertions(1);

	const sessions = ['a2', 'a3', 'a1'].map(id => session(id, 'new'));
	const mine = storedOf([chainOf(...sessions)]);
	const theirs = storedOf([chainOf(...sessions.toReversed())]);
	expect(idsOf(mine)).toStrictEqual(idsOf(theirs));
});

test('an errored Session of this Invocation keeps its place in its Attempt', () => {
	expect.assertions(1);

	const runs = storedOf([chainOf(session('a1', 'new')), chainOf()]);
	runs.add(1, { ...session('b1', 'new', { after: 'a1' }), completed: false });

	expect(idsOf(runs)).toStrictEqual([['a1', 'b1']]);
});

test('the message of an errored Session of an earlier Invocation is sent again', () => {
	expect.assertions(1);

	const errored = { ...session('b1', 'new', { after: 'a1' }), completed: false };
	const runs = storedOf([chainOf(session('a1', 'new')), chainOf(errored)]);
	expect(idsOf(runs)).toStrictEqual([['a1']]);
});

describe('the reason for new Sessions', () => {
	const stored = storedOf([
		chainOf(session(T1, 'new')),
		chainOf(session(T2, 'old', { reads: true })),
	]);
	const attempt = [session(T1, 'new')] as const;
	const open = { attempt, resume: 'resume' };
	const ended = { attempt };
	const changed = { type: 'changed', excerpts: [FILE] };

	test('the first message without a reusable Session explains the new ones', () => {
		expect.assertions(2);
		expect(stored.reuseOf([open])).toStrictEqual(changed);
		// The blocked Attempt never reached the edited message.
		expect(stored.reuseOf([open, ended])).toStrictEqual(changed);
	});

	test('an Attempt that a looser Grader lets go on joins the stored ones', () => {
		expect.assertions(1);

		const current = storedOf([chainOf(session(T1, 'new')), chainOf(session(T2, 'new'))]);
		expect(current.reuseOf([open])).toStrictEqual({
			type: 'reused',
		});
	});

	test('attempts that need nothing are reused', () => {
		expect.assertions(1);
		expect(stored.reuseOf([ended])).toStrictEqual({
			type: 'reused',
		});
	});
});

function storedOf(chains: readonly MessageSessions[]) {
	return new StoredAttempts({ messages: [], digests: DIGESTS, chains, blocked: [] });
}

function idsOf({ candidates }: StoredAttempts) {
	return candidates.map(sessions => sessions.map(({ id }) => id));
}

function chainOf(...sessions: readonly StoredEntry[]) {
	return { sessions, reached: new Set<string>(), broken: [] } satisfies MessageSessions;
}

interface Reply {
	/** The Session that answered the message before. */
	readonly after?: string;
	readonly reads?: boolean;
}

function session(id: string, digest: string, { after, reads = false }: Reply = {}) {
	const state = { [FILE]: digest };
	const observed = reads ? state : {};
	const stored: Writable<StoredEntry['session']> = {
		startedAt: id,
		versions: ['1.0.0'],
		session: { errors: [] },
		triggers: [],
		state,
		observed,
		pessimized: [],
		disclosed: [],
	};
	if (typeof after !== 'undefined') stored.continues = after;
	return {
		id,
		chain: 'chain',
		startedAt: id,
		completed: true,
		state,
		observed,
		directory: id,
		scores: new Set<string>(),
		session: stored,
	} satisfies StoredEntry;
}
