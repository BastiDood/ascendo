import type { Writable } from 'type-fest';
import { expect, test } from 'vitest';

import { StoredAttempts, type MessageSessions } from '#run/attempts/index.ts';
import { ResumeData } from '#run/resume.ts';
import type { StoredEntry } from '#run/store.ts';

import { ConversationRuns } from './runs.ts';

const FILE = 'probe:file:notes.md';
const T1 = '2026-01-01T00:00:01Z';
const T2 = '2026-01-01T00:00:02Z';
const T3 = '2026-01-01T00:00:03Z';
const META = {
	invocation: 'temp',
	version: '1.0.0',
	id: 'history',
	places: [],
	carried: { usage: {} },
};
const DIGESTS = new Map([[FILE, 'new']]);

test('an Attempt that lost its later message to a new Session needs a new record', async () => {
	expect.assertions(4);

	const ask = session(T1, 'new');
	const yes = session(T2, 'old', { after: T1 });
	const stored = storedOf([chainOf(ask), chainOf(yes)]);
	const runs = new ConversationRuns(stored);
	const record = runs.record([ask, yes], async () => await Promise.reject(new Error('unread')));
	expect(runs.recorded(1)).toHaveLength(1);
	stored.add(1, session(T3, 'new', { after: 'other', reads: true }));
	expect(idsOf(runs)).toStrictEqual([[T1]]);
	expect(runs.recorded(1)).toHaveLength(0);
	await expect(record).rejects.toThrow('unread');
});

test('the Attempts of this conversation come before the ones that this machine can continue', () => {
	expect.assertions(4);

	const open = [session('a1', 'new')] as const;
	const current = [session('a2', 'new')] as const;
	const ignored = session('a3', 'new');
	const stored = storedOf([chainOf(...open, ...current, ignored)]);
	const runs = new ConversationRuns(stored);
	const resume = new ResumeData('resume', META);
	runs.apply({ current: [{ attempt: current }], resumable: [{ attempt: open, resume }] });
	expect(idsOf(runs)).toStrictEqual([['a2'], ['a1']]);

	stored.add(0, session('b1', 'new'));
	expect(idsOf(runs)).toStrictEqual([['a2'], ['b1'], ['a1']]);
	expect(runs.held).toBe(2);
	// Another machine can still use the third one.
	expect(stored.candidates).toHaveLength(4);
});

function storedOf(chains: readonly MessageSessions[]) {
	return new StoredAttempts({ messages: [], digests: DIGESTS, chains, blocked: [] });
}

function idsOf({ attempts }: ConversationRuns) {
	return attempts.map(sessions => sessions.map(({ id }) => id));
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
		version: '1.0.0',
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
