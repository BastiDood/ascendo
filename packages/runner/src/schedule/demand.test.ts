import type { Condition } from '@ascendo/reporter';
import { describe, expect, test } from 'vitest';

import type { ReadRun } from '#score/index.ts';

import { asksForMore, demandOf, type Demand, type ScheduledCase } from './demand.ts';

const LIMIT = 5;

describe(demandOf, () => {
	test('starts Targets in both Conditions and Canaries with the Plugin alone', () => {
		expect.assertions(1);
		expect(countsOf(demandFor([target('t'), canary('c')], [], LIMIT))).toStrictEqual({
			baseline: { t: 1 },
			plugin: { t: 1, c: 1 },
		});
	});

	test('gives an undecided Role one more Attempt of every Case up to the limit', () => {
		expect.assertions(2);
		const cases = [target('a'), target('b')];
		const runs = [...runsOf('a', [1, 0], [1, 0]), ...runsOf('b', [1, 0], [1, 0])];
		const { plugin: next } = countsOf(demandFor(cases, runs, LIMIT));
		expect(next).toStrictEqual({ a: 3, b: 3 });
		const { plugin: last } = countsOf(demandFor(cases, runs, 2));
		expect(last).toStrictEqual({ a: 2, b: 2 });
	});

	test('asks for the Baseline of every Canary once one of them loses credit', () => {
		expect.assertions(3);
		const cases = [canary('a'), canary('b')];
		const passed = [...runsOf('a', [], [1, 1]), ...runsOf('b', [], [1, 1])];
		const { baseline } = countsOf(demandFor(cases, passed, LIMIT));
		expect(baseline).toStrictEqual({});

		const lost = [...runsOf('a', [], [1, 1]), ...runsOf('b', [], [1, 0.5])];
		expect(countsOf(demandFor(cases, lost, LIMIT))).toStrictEqual({
			baseline: { a: 2, b: 2 },
			plugin: { a: 2, b: 2 },
		});

		const compared = [...runsOf('a', [1, 1], [1, 1]), ...runsOf('b', [1, 1], [1, 0.5])];
		expect(countsOf(demandFor(cases, compared, LIMIT))).toStrictEqual({
			baseline: { a: 3, b: 3 },
			plugin: { a: 3, b: 3 },
		});
	});

	test('a Role with its Verdict asks for nothing more', () => {
		expect.assertions(1);
		const cases = Array.from({ length: 7 }, (_, index) => target(String(index)));
		const last = {
			baseline: new Map(cases.map(({ id }) => [id, 1])),
			plugin: new Map(cases.map(({ id }) => [id, 1])),
		};
		const runs = cases.flatMap(({ id }) => runsOf(id, [0], [1]));
		expect(demandOf(cases, runs, LIMIT, last)).toStrictEqual(last);
	});

	test('a Canary whose requirement reads the Baseline gets one beside each Plugin Run', () => {
		expect.assertions(1);
		const cases = [canary('a'), { ...canary('b'), needsBaseline: true }];
		expect(countsOf(demandFor(cases, [], LIMIT))).toStrictEqual({
			baseline: { b: 1 },
			plugin: { a: 1, b: 1 },
		});
	});

	test('a Blocked Canary asks for the Baseline', () => {
		expect.assertions(1);
		const blocked: ReadRun = { case: 'a', condition: 'plugin', attempt: 1, status: 'blocked' };
		expect(countsOf(demandFor([canary('a')], [blocked], LIMIT))).toStrictEqual({
			baseline: { a: 1 },
			plugin: { a: 1 },
		});
	});

	test('never asks for fewer Attempts than before', () => {
		expect.assertions(1);
		const last = { baseline: new Map([['a', 2]]), plugin: new Map([['a', 2]]) };
		// A new Attempt took the place of the one that had lost credit.
		const demand = demandOf([canary('a')], runsOf('a', [], [1, 1]), LIMIT, last);
		expect(countsOf(demand)).toStrictEqual({ baseline: { a: 2 }, plugin: { a: 3 } });
	});
});

test('only a higher count asks for more', () => {
	expect.assertions(2);
	const last = { baseline: new Map([['a', 2]]), plugin: new Map([['a', 2]]) };
	const fewer = { baseline: new Map<string, number>(), plugin: new Map([['a', 2]]) };
	expect(asksForMore(fewer, last)).toBe(false);
	expect(asksForMore({ ...fewer, plugin: new Map([['b', 1]]) }, last)).toBe(true);
});

/** The demand after `runs`. The last one asked for exactly these Runs. */
function demandFor(cases: readonly ScheduledCase[], runs: readonly ReadRun[], limit: number) {
	const last = { baseline: new Map<string, number>(), plugin: new Map<string, number>() };
	for (const { case: id, condition, attempt } of runs) last[condition].set(id, attempt);
	return demandOf(cases, runs, limit, last);
}

function target(id: string) {
	return { id, root: id, role: 'target', needsBaseline: false } satisfies ScheduledCase;
}

function canary(id: string) {
	return { id, root: id, role: 'canary', needsBaseline: false } satisfies ScheduledCase;
}

function runsOf(id: string, baseline: readonly number[], plugin: readonly number[]) {
	const scores: readonly (readonly [Condition, readonly number[]])[] = [
		['baseline', baseline],
		['plugin', plugin],
	];
	return scores.flatMap(([condition, own]) =>
		own.map((score, index): ReadRun => ({
			case: id,
			condition,
			attempt: index + 1,
			status: 'completed',
			score,
		})),
	);
}

function countsOf({ baseline, plugin }: Demand) {
	return { baseline: Object.fromEntries(baseline), plugin: Object.fromEntries(plugin) };
}
