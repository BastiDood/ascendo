import { describe, expect, test } from 'vitest';

import type { UnitId } from '#adapter/harness.ts';

import {
	chooseGeneration,
	digestObserved,
	forcedMarker,
	generationsAmong,
	numbersAmong,
	observationDigests,
	type Entry,
	type ObservedDigests,
	type StoredAttempt,
	type StoredGeneration,
} from './generation.ts';

/** The current digests: skill `triage` at `t1` and doc `labels` at `l1`. */
const DIGESTS = new Map([
	['probe:skills/triage/SKILL.md', 't1'],
	['probe:skills/triage/labels.md', 'l1'],
]);

const PLUGIN = { force: false, minimum: 3, digests: DIGESTS };

describe(numbersAmong, () => {
	test('reads each positive integer directory as a number, and no staging directory or file', () => {
		expect.assertions(1);

		const entries = [directory('2'), directory('2.staging-0b5e'), directory('01'), file('3')];

		expect([...numbersAmong(entries)]).toStrictEqual([2]);
	});
});

describe(generationsAmong, () => {
	test('lists the generations from the highest one that `--force` started, a marker alone included', () => {
		expect.assertions(1);

		const entries = [
			directory('1'),
			directory('2'),
			file(forcedMarker(2)),
			directory('3'),
			file(forcedMarker(3)),
			file(forcedMarker(4)),
			directory('5.forced'),
		];

		expect([...generationsAmong(entries)]).toStrictEqual([4]);
	});

	test('stays on the generation that `--force` started, even when an older one has more attempts', () => {
		expect.assertions(1);

		const entries = [directory('1'), directory('2'), file(forcedMarker(2))];
		const attempts = new Map([
			[1, [...wave('t1'), attempt({})]],
			[2, wave('t1')],
		]);

		expect(lookup(entries, attempts)).toBe(2);
	});

	test('starts a new generation after an interrupted forced one, instead of falling back', () => {
		expect.assertions(2);

		const entries = [directory('1'), directory('2'), file(forcedMarker(2))];
		const interrupted = new Map([
			[1, wave('t1')],
			[2, wave('t1').slice(0, 2)],
		]);

		expect(lookup(entries, interrupted)).toBe(3);
		expect(lookup([directory('1'), file(forcedMarker(2))], new Map([[1, wave('t1')]]))).toBe(3);
	});

	test('finds an old generation above the floor again after a revert', () => {
		expect.assertions(1);

		// `--force` started generation 2 at `t1`, generation 3 ran after an edit to `t2`; the edit is reverted.
		const entries = [directory('1'), directory('2'), file(forcedMarker(2)), directory('3')];
		const attempts = new Map([
			[1, [...wave('t1'), attempt({})]],
			[2, wave('t1')],
			[3, wave('t2')],
		]);

		expect(lookup(entries, attempts)).toBe(2);
	});
});

/** The generation that a plain run chooses among the entries of a chain with these attempts. */
function lookup(
	entries: readonly Entry[],
	attempts: ReadonlyMap<number, readonly StoredAttempt[]>,
) {
	const generations = Array.from(generationsAmong(entries), number => ({
		number,
		attempts: attempts.get(number) ?? [],
	}));
	return chooseGeneration(generations, PLUGIN);
}

describe(chooseGeneration, () => {
	test('starts a chain without a generation at 1, with or without `--force`', () => {
		expect.assertions(2);

		expect(chooseGeneration([], PLUGIN)).toBe(1);
		expect(chooseGeneration([], { ...PLUGIN, force: true })).toBe(1);
	});

	test('reuses a generation whose observations hold, and starts a new one with `--force`', () => {
		expect.assertions(2);

		const generations = [stored(1, wave('t1'))];

		expect(chooseGeneration(generations, PLUGIN)).toBe(1);
		expect(chooseGeneration(generations, { ...PLUGIN, force: true })).toBe(2);
	});

	test('starts the generation after the highest one when a unit changed, past any gap', () => {
		expect.assertions(1);

		// A count of the generations would pick 3, which the store already holds.
		const generations = [stored(1, wave('t0')), stored(3, wave('t0'))];

		expect(chooseGeneration(generations, PLUGIN)).toBe(4);
	});

	test('invalidates a generation when an observation of any attempt no longer holds', () => {
		expect.assertions(4);

		const changed = attempt({ 'probe:skills/triage/labels.md': 'l0' });
		const errored = attempt({ 'probe:skills/triage/labels.md': 'l0' }, false);
		const gone = attempt({ 'probe:skills/old/SKILL.md': 'o1' });
		const unreadable = { completed: false };

		for (const last of [changed, errored, gone, unreadable]) {
			expect(chooseGeneration([stored(1, [...wave('t1'), last])], PLUGIN)).toBe(2);
		}
	});

	test('reuses a generation only with the minimum of completed attempts, errored ones not counted', () => {
		expect.assertions(2);

		const partial = [...wave('t1').slice(0, 2), attempt({}, false)];

		expect(chooseGeneration([stored(1, partial)], PLUGIN)).toBe(2);
		expect(chooseGeneration([stored(1, partial)], { ...PLUGIN, minimum: 0 })).toBe(1);
	});

	test('prefers the valid generation with the most completed attempts, then the lower number', () => {
		expect.assertions(2);

		const more = [...wave('t1'), attempt({})];

		expect(chooseGeneration([stored(1, wave('t1')), stored(2, more)], PLUGIN)).toBe(2);
		expect(chooseGeneration([stored(2, wave('t1')), stored(1, wave('t1'))], PLUGIN)).toBe(1);
	});
});

function stored(number: number, attempts: readonly StoredAttempt[]) {
	return { number, attempts } satisfies StoredGeneration;
}

function directory(name: string) {
	return new Listed(name, true);
}

function file(name: string) {
	return new Listed(name, false);
}

/** An entry as `readdir` lists it. */
class Listed implements Entry {
	readonly name: string;
	readonly isDirectory: () => boolean;

	constructor(name: string, directory: boolean) {
		this.name = name;
		this.isDirectory = () => directory;
	}
}

/** Three completed attempts that observed the triage skill at `digest`. */
function wave(digest: string) {
	return Array.from({ length: 3 }, () => attempt({ 'probe:skills/triage/SKILL.md': digest }));
}

function attempt(units: Readonly<Record<string, string>>, completed = true) {
	return { completed, observed: { whole: [], units } } satisfies StoredAttempt;
}

describe(digestObserved, () => {
	const digests = observationDigests([
		{
			name: 'probe',
			digests: {
				full: 'full1',
				units: new Map([['probe:skills/triage/SKILL.md', 't1']] as const),
			},
		},
		{ name: 'other', digests: { full: 'full2', units: new Map<UnitId, string>() } },
	]);

	test('records each unit with its digest, and each whole plugin as `<plugin>:*` with its full digest', () => {
		expect.assertions(1);

		const observed = digestObserved(
			{
				whole: new Set(['other']),
				units: new Set(['probe:skills/triage/SKILL.md'] as const),
			},
			digests,
		);

		expect(observed).toStrictEqual({
			whole: ['other'],
			units: { 'other:*': 'full2', 'probe:skills/triage/SKILL.md': 't1' },
		} satisfies ObservedDigests);
	});
});
