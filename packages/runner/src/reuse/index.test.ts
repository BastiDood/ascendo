import type { ExcerptId } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import {
	digestObserved,
	observationDigests,
	rerunOf,
	reusableSessions,
	withDeclared,
	type ObservedDigests,
	type ReusableSession,
} from './index.ts';

const SKILL = 'probe:body:skills/triage/SKILL.md';
const LABELS = 'probe:body:skills/labels/SKILL.md';

/** The current digests of both skills. */
const DIGESTS = new Map([
	[SKILL, 't1'],
	[LABELS, 'l1'],
]);
const NOW = { [SKILL]: 't1', [LABELS]: 'l1' };
const OLD_LABELS = { [SKILL]: 't1', [LABELS]: 'l0' };

describe(withDeclared, () => {
	const declared = {
		dependencies: new Set<string>(),
		files: [{ plugin: 'probe', pattern: 'shared/**' }],
	};
	const OLD_NOTES = 'probe:file:shared/old.md';

	test('a file that a pattern matches and that the plugin lost rules out the sessions before', () => {
		expect.assertions(2);
		expect(reusableWith({ ...NOW, [OLD_NOTES]: 'o1' })).toHaveLength(0);
		// A file outside the pattern says nothing.
		expect(reusableWith({ ...NOW, 'probe:file:notes/old.md': 'o1' })).toHaveLength(1);
	});

	test('a pattern alone rules out no session', () => {
		expect.assertions(1);
		expect(reusableWith(NOW)).toHaveLength(1);
	});

	function reusableWith(state: ReusableSession['state']) {
		const chain = chainOf([session('a1', state, [SKILL])]);
		return reusableSessions(withDeclared(chain, declared, DIGESTS), DIGESTS);
	}
});

describe(reusableSessions, () => {
	test('reuses sessions of another plugin state when no session ever used the edited skill', () => {
		expect.assertions(1);

		const sessions = wave('a', OLD_LABELS, SKILL);
		expect(idsOf(sessions)).toStrictEqual(['a1', 'a2', 'a3']);
	});

	test('one use of the edited skill rules out every session before the edit, also those that skipped it', () => {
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
});

describe(rerunOf, () => {
	test('names the changed dependencies of the closest session, the latest on a tie', () => {
		expect.assertions(1);

		const both = session('a', { [SKILL]: 't0', [LABELS]: 'l0' }, [SKILL, LABELS], '2026-01-01');
		const skill = session('b', { [SKILL]: 't0', [LABELS]: 'l1' }, [], '2026-01-02');
		const labels = session('c', OLD_LABELS, [], '2026-01-03');

		expect(rerunOf(chainOf([both, labels, skill]), DIGESTS)).toStrictEqual({
			type: 'changed',
			dependencies: [LABELS],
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
	test('records each dependency with its digest and each whole plugin as `<plugin>:*` with its full digest', () => {
		expect.assertions(1);

		const digests = observationDigests(
			[
				{
					name: 'probe',
					digests: { full: 'full1', dependencies: new Map([[SKILL, 't1']]) },
				},
				{
					name: 'other',
					digests: { full: 'full2', dependencies: new Map<ExcerptId, string>() },
				},
			],
			[],
		);

		expect(
			digestObserved(
				{ whole: new Set(['other']), dependencies: new Set([SKILL]) },
				digests,
				[],
			),
		).toStrictEqual({
			'other:*': 'full2',
			[SKILL]: 't1',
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
	return Array.from({ length: 3 }, (_, index) => session(`${prefix}${index + 1}`, state, reads));
}

function session(
	id: string,
	state: ReusableSession['state'],
	reads: readonly string[],
	startedAt = `2026-01-01T${id}`,
) {
	const observed = Object.fromEntries(reads.map(path => [path, state[path] ?? '']));
	return {
		id,
		startedAt,
		completed: true,
		state,
		observed,
	} satisfies ReusableSession;
}
