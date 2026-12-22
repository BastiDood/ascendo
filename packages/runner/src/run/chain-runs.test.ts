import { expect, test } from 'vitest';

import { ChainRuns, type OpenedChain } from './chain-runs.ts';
import type { StoredEntry } from './store.ts';

const FILE = 'probe:file:notes.md';
const DIGESTS = new Map([[FILE, 'new']]);

test('a new session that reads an edited file drops the older sessions that skipped it', () => {
	expect.assertions(2);

	const runs = new ChainRuns(opened(['a1', 'a2', 'a3'].map(id => old(id))));
	expect(idsOf(runs)).toStrictEqual(['a1', 'a2', 'a3']);
	runs.add(entry('b1', 'new', true));
	expect(idsOf(runs)).toStrictEqual(['b1']);
});

test('an errored session of this invocation keeps its place after the completed ones', () => {
	expect.assertions(1);

	const runs = new ChainRuns(opened([]));
	runs.add({ ...entry('b1', 'new', false), completed: false });
	runs.add(entry('b2', 'new', false));

	expect(idsOf(runs)).toStrictEqual(['b2', 'b1']);
});

test('a session without evidence for a new grader counts for its reads but not as a run', () => {
	expect.assertions(2);

	const reader = entry('a1', 'old', true);
	const others = ['a2', 'a3', 'a4'].map(id => old(id));
	const runs = new ChainRuns(
		opened(
			[reader, ...others],
			others.map(({ id }) => id),
		),
	);
	const { reuse } = new ChainRuns(opened(others, []));

	expect(idsOf(runs)).toStrictEqual([]);
	expect(reuse).toStrictEqual({ type: 'unscored' });
});

test('a later wave keeps the sessions of the first one and adds those of another invocation', () => {
	expect.assertions(2);

	const first = new ChainRuns(opened([]));
	const own = entry('b1', 'new', false);
	first.add(own);
	const second = first.reread(opened([own, entry('b2', 'new', false)]));
	expect(idsOf(second)).toStrictEqual(['b1', 'b2']);
	expect(second.reuse).toStrictEqual({ type: 'new' });
});

function idsOf({ entries }: ChainRuns) {
	return entries.map(({ id }) => id);
}

// oxlint-disable-next-line slopstopper/prefer-class-over-factory -- a fixture of a plain contract
function opened(sessions: readonly StoredEntry[], usable = sessions.map(({ id }) => id)) {
	return {
		start: { kind: 'world', world: [], digest: 'start' },
		key: 'chain',
		stored: { sessions, reached: new Set<string>(), broken: [] },
		usable: ({ id }) => usable.includes(id),
		digests: DIGESTS,
	} satisfies OpenedChain;
}

function old(id: string) {
	return entry(id, 'old', false);
}

function entry(id: string, digest: string, reads: boolean) {
	const state = { [FILE]: digest };
	const observed = { whole: [], excerpts: reads ? state : {} };
	return {
		id,
		chain: 'chain',
		startedAt: id,
		completed: true,
		state,
		observed,
		directory: id,
		scores: new Set<string>(),
		session: {
			startedAt: id,
			platform: 'linux',
			versions: ['1.0.0'],
			session: { errors: [] },
			triggers: [],
			state,
			observed,
			pessimized: [],
			disclosed: [],
		},
	} satisfies StoredEntry;
}
