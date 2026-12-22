import type { ExcerptId } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import {
	chooseGeneration,
	digestObserved,
	numbersAmong,
	observationDigests,
	type Entry,
	type ObservedDigests,
	type StoredAttempt,
	type StoredGeneration,
} from './generation.ts';

/** The current digests: skill `triage` at `t1` and doc `labels` at `l1`. */
const DIGESTS = new Map([
	['probe:body:skills/triage/SKILL.md', 't1'],
	['probe:file:skills/triage/labels.md', 'l1'],
]);

const PLUGIN = { force: false, minimum: 3, digests: DIGESTS };

describe(numbersAmong, () => {
	test('reads each positive integer directory as a number and no other directory or file', () => {
		expect.assertions(1);

		const entries = [directory('2'), directory('01'), file('3')];
		expect(numbersAmong(entries).toArray()).toStrictEqual([2]);
	});
});

function directory(name: string) {
	return new Listed(name, true);
}

function file(name: string) {
	return new Listed(name, false);
}

describe(chooseGeneration, () => {
	test('starts the generation after the highest one past any gap when an excerpt changed', () => {
		expect.assertions(1);

		// A count of the generations would pick 3, which the store already holds.
		const generations = [stored(1, wave('t0')), stored(3, wave('t0'))];
		expect(chooseGeneration(generations, PLUGIN)).toMatchObject({ number: 4 });
	});

	test('invalidates a generation when an observation of any attempt no longer holds', () => {
		expect.assertions(4);

		const changed = attempt({ 'probe:file:skills/triage/labels.md': 'l0' });
		const errored = attempt({ 'probe:file:skills/triage/labels.md': 'l0' }, false);
		const gone = attempt({ 'probe:body:skills/old/SKILL.md': 'o1' });
		const unreadable = { completed: false };
		for (const last of [changed, errored, gone, unreadable]) {
			expect(chooseGeneration([stored(1, [...wave('t1'), last])], PLUGIN)).toMatchObject({
				number: 2,
			});
		}
	});

	test('reuses a generation only with the minimum of completed attempts, errored ones not counted', () => {
		expect.assertions(2);

		const partial = [...wave('t1').slice(0, 2), attempt({}, false)];
		expect(chooseGeneration([stored(1, partial)], PLUGIN)).toMatchObject({ number: 2 });
		expect(chooseGeneration([stored(1, partial)], { ...PLUGIN, minimum: 0 })).toMatchObject({
			number: 1,
		});
	});

	test('prefers the valid generation with the most completed attempts, then the lower number', () => {
		expect.assertions(2);

		const more = [...wave('t1'), attempt({})];

		expect(chooseGeneration([stored(1, wave('t1')), stored(2, more)], PLUGIN)).toMatchObject({
			number: 2,
		});
		expect(
			chooseGeneration([stored(2, wave('t1')), stored(1, wave('t1'))], PLUGIN),
		).toMatchObject({ number: 1 });
	});
});

// Each test also pins the number. The reason never changes it.
describe('the reuse of a chosen generation', () => {
	test('distinguishes a reused generation, a new chain, and a refresh that restarts at 1', () => {
		expect.assertions(3);

		const generations = [stored(1, wave('t1'))];

		expect(chooseGeneration(generations, PLUGIN)).toStrictEqual({
			number: 1,
			reuse: { type: 'reused' },
		});
		expect(chooseGeneration([], PLUGIN)).toStrictEqual({ number: 1, reuse: { type: 'new' } });
		expect(chooseGeneration(generations, { ...PLUGIN, force: true })).toStrictEqual({
			number: 1,
			reuse: { type: 'forced' },
		});
	});

	test('names the changed excerpts of the closest generation, the higher number on a tie', () => {
		expect.assertions(2);

		// Generation 1 ran before an edit of `triage`, generation 2 before an edit of `labels`.
		const linear = [stored(1, labelsWave('t0', 'l0')), stored(2, labelsWave('t1', 'l0'))];
		const tied = [stored(1, labelsWave('t0', 'l1')), stored(2, labelsWave('t1', 'l0'))];

		expect(chooseGeneration(linear, PLUGIN)).toStrictEqual({
			number: 3,
			reuse: { type: 'changed', excerpts: ['probe:file:skills/triage/labels.md'] },
		});
		expect(chooseGeneration(tied, PLUGIN)).toStrictEqual({
			number: 3,
			reuse: { type: 'changed', excerpts: ['probe:file:skills/triage/labels.md'] },
		});
	});

	test('prefers a generation that holds with too few completed attempts', () => {
		expect.assertions(1);

		const partial = [...wave('t1').slice(0, 2), attempt({}, false)];

		expect(chooseGeneration([stored(1, wave('t0')), stored(2, partial)], PLUGIN)).toStrictEqual(
			{
				number: 3,
				reuse: { type: 'incomplete', completed: 2 },
			},
		);
	});

	test('reuses nothing from a generation without a completed attempt, even without a minimum', () => {
		expect.assertions(2);

		const baseline = { ...PLUGIN, minimum: 0 };

		expect(chooseGeneration([stored(1, [attempt({}, false)])], baseline)).toStrictEqual({
			number: 1,
			reuse: { type: 'incomplete', completed: 0 },
		});
		expect(chooseGeneration([stored(1, [])], baseline)).toStrictEqual({
			number: 1,
			reuse: { type: 'new' },
		});
	});

	test('explains a rerun by unreadable attempts only without a readable generation', () => {
		expect.assertions(2);

		const unreadable = stored(2, [{ completed: false }]);

		expect(chooseGeneration([unreadable], PLUGIN)).toStrictEqual({
			number: 3,
			reuse: { type: 'unreadable' },
		});
		expect(chooseGeneration([stored(1, wave('t0')), unreadable], PLUGIN)).toStrictEqual({
			number: 3,
			reuse: { type: 'changed', excerpts: ['probe:body:skills/triage/SKILL.md'] },
		});
	});
});

/** Three completed attempts that observed the triage skill at `digest`. */
function wave(digest: string) {
	return Array.from({ length: 3 }, () =>
		attempt({ 'probe:body:skills/triage/SKILL.md': digest }),
	);
}

/** Three completed attempts that observed the triage skill and its labels doc at these digests. */
function labelsWave(triage: string, labels: string) {
	return Array.from({ length: 3 }, () =>
		attempt({
			'probe:body:skills/triage/SKILL.md': triage,
			'probe:file:skills/triage/labels.md': labels,
		}),
	);
}

function attempt(excerpts: Readonly<Record<string, string>>, completed = true) {
	return { completed, observed: { whole: [], excerpts } } satisfies StoredAttempt;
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

test('a handler edit invalidates the entire Generation only where it ran', () => {
	expect.assertions(3);
	const path = '+servers/docs/search/+handler.ts';
	const before = observationDigests([], [{ handlers: new Map([[path, 'old']]) }]);
	const after = observationDigests([], [{ handlers: new Map([[path, 'new']]) }]);
	const reads = { whole: new Set<string>(), excerpts: new Set<ExcerptId>() };
	const skipped = { completed: true, observed: digestObserved(reads, [], before) };
	const used = { completed: true, observed: digestObserved(reads, [path], before) };
	const rule = { force: false, minimum: 0, digests: after };

	expect(chooseGeneration([stored(1, [skipped])], rule)).toMatchObject({
		reuse: { type: 'reused' },
	});
	const plugin = { ...rule, minimum: 3 };
	expect(chooseGeneration([stored(1, [skipped, used])], plugin)).toStrictEqual({
		number: 2,
		reuse: { type: 'changed', excerpts: [path] },
	});
	expect(chooseGeneration([stored(1, [skipped, skipped, used])], plugin)).toStrictEqual({
		number: 2,
		reuse: { type: 'changed', excerpts: [path] },
	});
});

function stored(number: number, attempts: readonly StoredAttempt[]) {
	return { number, attempts } satisfies StoredGeneration;
}

describe(digestObserved, () => {
	const digests = observationDigests(
		[
			{
				name: 'probe',
				digests: {
					full: 'full1',
					excerpts: new Map([['probe:body:skills/triage/SKILL.md', 't1']] as const),
				},
			},
			{ name: 'other', digests: { full: 'full2', excerpts: new Map<ExcerptId, string>() } },
		],
		[],
	);

	test('records each excerpt with its digest and each whole plugin as `<plugin>:*` with its full digest', () => {
		expect.assertions(1);

		const observed = digestObserved(
			{
				whole: new Set(['other']),
				excerpts: new Set(['probe:body:skills/triage/SKILL.md'] as const),
			},
			[],
			digests,
		);

		expect(observed).toStrictEqual({
			whole: ['other'],
			excerpts: { 'other:*': 'full2', 'probe:body:skills/triage/SKILL.md': 't1' },
		} satisfies ObservedDigests);
	});
});
