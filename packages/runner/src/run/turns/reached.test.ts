import type { AdapterSettings } from '@ascendo/core';
import { expect, test } from 'vitest';

import type { Start, TurnStart } from '#run/chain.ts';

import { reachedRecordings, type ReachedStart } from './reached.ts';

const WORLD = { kind: 'world', world: [], digest: 'start' } satisfies Start;

test('branches share one Recording and keep every Turn before it', () => {
	expect.assertions(1);
	const root = recording('root', WORLD);
	const middle = recording('middle', root);
	expect(
		idsOf([
			{ opened: recording('left', middle) },
			{ opened: recording('right', middle) },
			{ opened: WORLD, chosen: WORLD },
		]),
	).toStrictEqual(['left', 'middle', 'root', 'right']);
});

test('a failed check still reports its Recording without the Turns after it', () => {
	expect.assertions(1);
	const failed = recording('failed', recording('root', WORLD));
	expect(idsOf([{ chosen: { kind: 'blocked', recording: failed } }])).toStrictEqual([
		'failed',
		'root',
	]);
});

test('the Runs that count decide the Recording when a stop interrupts a move', () => {
	expect.assertions(1);
	expect(
		idsOf([{ opened: recording('counted', WORLD), chosen: recording('next', WORLD) }, {}]),
	).toStrictEqual(['counted']);
});

function idsOf(starts: Iterable<ReachedStart>) {
	return reachedRecordings(starts)
		.map(({ entry: { id } }) => id)
		.toArray();
}

function recording(id: string, origin: Start) {
	const observed = { whole: [], excerpts: {} };
	return {
		kind: 'turn',
		job: {
			turn: {
				id,
				conversation: { id: 'setup', directory: 'setup' },
				prompt: '',
				triggers: { checked: [], expected: [] },
				overrides: new Map<string, AdapterSettings>(),
				plugins: [],
				world: [],
				directory: id,
				graders: [],
				judges: [],
			},
			condition: 'plugin',
			before: null,
			judgeSteps: 0,
			downstream: 0,
			priority: 0,
		},
		origin,
		entry: {
			id,
			chain: 'chain',
			startedAt: id,
			completed: true,
			state: {},
			observed,
			directory: id,
			scores: new Set<string>(),
			session: {
				startedAt: id,
				versions: ['1.0.0'],
				session: { errors: [] },
				triggers: [],
				state: {},
				observed,
				pessimized: [],
				disclosed: [],
			},
		},
		world: [],
		digest: id,
	} satisfies TurnStart;
}
