import type { ExcerptId } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import {
	digestObserved,
	observationDigests,
	rerunOf,
	reusableSessions,
	type ObservedDigests,
	type ReusableSession,
} from './reuse.ts';

const SKILL = 'probe:body:skills/triage/SKILL.md';
const LABELS = 'probe:file:skills/triage/labels.md';

/** The current digests of both files. */
const DIGESTS = new Map([
	[SKILL, 't1'],
	[LABELS, 'l1'],
]);
const NOW = { [SKILL]: 't1', [LABELS]: 'l1' };
const OLD_LABELS = { [SKILL]: 't1', [LABELS]: 'l0' };

describe(reusableSessions, () => {
	test('reuses sessions of another plugin state when no session ever read the edited file', () => {
		expect.assertions(1);

		const sessions = wave('a', OLD_LABELS, SKILL);
		expect(idsOf(sessions)).toStrictEqual(['a1', 'a2', 'a3']);
	});

	test('one read of the edited file rules out every session before the edit, also those that skipped it', () => {
		expect.assertions(2);

		const skipped = wave('a', OLD_LABELS, SKILL);
		const reader = session('b1', OLD_LABELS, [LABELS]);
		const errored = { ...reader, completed: false };
		expect(idsOf([...skipped, reader])).toStrictEqual([]);
		expect(idsOf([...skipped, errored])).toStrictEqual([]);
	});

	test('a read in a later plugin state still rules out the older sessions', () => {
		expect.assertions(1);

		// The lucky sessions of the second state skipped the file. The first state proves that runs read it.
		const first = wave('a', { [SKILL]: 't1', [LABELS]: 'l-1' }, LABELS);
		const lucky = wave('b', OLD_LABELS, SKILL);
		expect(idsOf([...first, ...lucky])).toStrictEqual([]);
	});

	test('counts sessions of every state that agrees with the current one on what the chain reached', () => {
		expect.assertions(2);

		const other = session('a1', OLD_LABELS, [SKILL]);
		const current = session('b1', NOW, [SKILL]);
		const reader = session('b1', NOW, [LABELS]);

		expect(idsOf([other, current])).toStrictEqual(['a1', 'b1']);
		expect(idsOf([other, reader])).toStrictEqual(['b1']);
	});

	test('a session that this machine cannot use still counts for its reads', () => {
		expect.assertions(1);

		const sessions = wave('a', OLD_LABELS, SKILL);
		sessions.push(session('b1', OLD_LABELS, [LABELS]));
		const chain = chainOf(sessions);
		expect(reusableSessions(chain, DIGESTS, ({ id }) => id !== 'b1')).toStrictEqual([]);
	});

	test('keeps the reads of deleted sessions', () => {
		expect.assertions(1);

		const sessions = wave('a', OLD_LABELS, SKILL);
		expect(idsOf(sessions, { reached: [LABELS] })).toStrictEqual([]);
	});

	test('trusts only the current state next to an unreadable session', () => {
		expect.assertions(1);

		const sessions = wave('a', OLD_LABELS, SKILL);
		sessions.push(session('b1', NOW, []));
		expect(idsOf(sessions, { broken: ['c1'] })).toStrictEqual(['b1']);
	});

	test('gives the same sessions in the same order whatever store they come from', () => {
		expect.assertions(1);

		const mine = [session('b', NOW, [], '2026-01-02'), session('c', NOW, [], '2026-01-01')];
		const theirs = session('a', NOW, [], '2026-01-02');
		expect(idsOf([...mine, theirs])).toStrictEqual(idsOf([theirs, ...mine.toReversed()]));
	});
});

describe(rerunOf, () => {
	test('names the changed files of the closest session, the latest on a tie', () => {
		expect.assertions(1);

		const both = session('a', { [SKILL]: 't0', [LABELS]: 'l0' }, [SKILL, LABELS], '2026-01-01');
		const skill = session('b', { [SKILL]: 't0', [LABELS]: 'l1' }, [], '2026-01-02');
		const labels = session('c', OLD_LABELS, [], '2026-01-03');

		expect(rerunOf(chainOf([both, labels, skill]), DIGESTS)).toStrictEqual({
			type: 'changed',
			excerpts: [LABELS],
		});
	});

	test('distinguishes an empty chain, an unreadable one, and one with only errored sessions', () => {
		expect.assertions(3);

		const errored = { ...session('b', NOW, []), completed: false };

		expect(rerunOf(chainOf([]), DIGESTS)).toStrictEqual({ type: 'new' });
		expect(rerunOf({ ...chainOf([]), broken: ['a'] }, DIGESTS)).toStrictEqual({
			type: 'unreadable',
		});
		expect(rerunOf(chainOf([errored]), DIGESTS)).toStrictEqual({ type: 'errored' });
	});
});

test('a handler edit rules out sessions only when one of them ran the handler', () => {
	expect.assertions(2);

	const path = '+servers/docs/search/+handler.ts';
	const before = observationDigests([], [{ handlers: new Map([[path, 'old']]) }]);
	const digests = observationDigests([], [{ handlers: new Map([[path, 'new']]) }]);
	const state = Object.fromEntries(before);
	expect(reusableSessions(chainOf([session('a', state, [])]), digests)).toHaveLength(1);
	expect(
		reusableSessions(chainOf([session('a', state, []), session('b', state, [path])]), digests),
	).toHaveLength(0);
});

describe(digestObserved, () => {
	test('records each excerpt with its digest and each whole plugin as `<plugin>:*` with its full digest', () => {
		expect.assertions(1);

		const digests = observationDigests(
			[
				{
					name: 'probe',
					digests: { full: 'full1', excerpts: new Map([[SKILL, 't1']] as const) },
				},
				{
					name: 'other',
					digests: { full: 'full2', excerpts: new Map<ExcerptId, string>() },
				},
			],
			[],
		);

		expect(
			digestObserved(
				{ whole: new Set(['other']), excerpts: new Set([SKILL] as const) },
				digests,
				[],
			),
		).toStrictEqual({
			whole: ['other'],
			excerpts: { 'other:*': 'full2', [SKILL]: 't1' },
		} satisfies ObservedDigests);
	});
});

interface Rule {
	readonly reached?: readonly string[];
	readonly broken?: readonly string[];
}

function idsOf(sessions: readonly ReusableSession[], { reached = [], broken = [] }: Rule = {}) {
	const chain = { sessions, reached: new Set(reached), broken };
	return reusableSessions(chain, DIGESTS).map(({ id }) => id);
}

function chainOf(sessions: readonly ReusableSession[]) {
	return { sessions, reached: new Set<string>(), broken: [] };
}

/** Three completed sessions that ran in one plugin state and read the same files. */
function wave(prefix: string, state: ReusableSession['state'], ...reads: readonly string[]) {
	return [1, 2, 3].map(index => session(`${prefix}${index}`, state, reads));
}

function session(
	id: string,
	state: ReusableSession['state'],
	reads: readonly string[],
	startedAt = `2026-01-01T${id}`,
) {
	const excerpts = Object.fromEntries(reads.map(path => [path, state[path] ?? '']));
	return {
		id,
		startedAt,
		completed: true,
		state,
		observed: { whole: [], excerpts },
	} satisfies ReusableSession;
}
