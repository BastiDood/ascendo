import { join } from 'node:path';

import { assert, describe, expect, test } from 'vitest';

import type { StoredAttempt } from '#run/generation.ts';
import { planChains, type PlannedCase, type PlannedTurn } from '#run/plan/index.ts';

import { chosenGenerations, staleEntries, turnTreeOf, type ListedChain } from './prune.ts';

interface Turn extends PlannedTurn {
	readonly id: string;
}

const SKILL = 'probe:body:skills/triage/SKILL.md';

/** The current digest of the triage skill is `t1`. */
const RULE = { minimum: 3, digests: new Map([[SKILL, 't1']]) };

describe(chosenGenerations, () => {
	test('keeps only the generation that the next run reuses', () => {
		expect.assertions(1);

		const most = generation(3, [...wave('t1'), ...wave('t1')]);
		const stored = [generation(1, wave('t0')), generation(2, wave('t1')), most];
		expect(chosenGenerations(stored, RULE)).toStrictEqual([most]);
	});

	test('keeps nothing when no generation is valid', () => {
		expect.assertions(1);

		expect(chosenGenerations([generation(1, wave('t0'))], RULE)).toStrictEqual([]);
	});
});

describe(staleEntries, () => {
	test('deletes a chain out of use as a whole and the generations that a chain in use drops', () => {
		expect.assertions(1);

		const listed = [
			{ kind: 'sessions', directory: 'gone' },
			{ kind: 'turns', directory: 'kept' },
			{ kind: 'sessions', directory: 'some' },
		] satisfies ListedChain[];
		const dropped = new Map([
			['kept', []],
			['some', [1, 3]],
		]);

		expect(staleEntries(listed, dropped).toArray()).toStrictEqual([
			{ kind: 'sessions', entry: 'gone', whole: true },
			{ kind: 'sessions', entry: join('some', '1'), whole: false },
			{ kind: 'sessions', entry: join('some', '3'), whole: false },
		]);
	});
});

describe(turnTreeOf, () => {
	test('hangs each case and each turn below the turn that it continues', () => {
		expect.assertions(2);

		const first: Turn = { id: 'first' };
		const second: Turn = { id: 'second', parent: first };
		const cases: PlannedCase[] = [
			{ judges: [] },
			{ judges: [], continues: second },
			{ judges: [], continues: second },
			{ judges: [], continues: first },
		];
		const chains = planChains({ cases, conditions: ['plugin'] });
		const [plain, deep, deeper, shallow] = chains;
		const { roots, starting } = turnTreeOf(chains);

		assert(typeof deep?.turn !== 'undefined');
		assert(typeof shallow?.turn !== 'undefined');

		const below = { job: deep.turn, turns: [], cases: [deep, deeper] };

		expect(starting).toStrictEqual([plain]);
		expect(roots).toStrictEqual(
			new Set([{ job: shallow.turn, turns: [below], cases: [shallow] }]),
		);
	});
});

function generation(number: number, attempts: readonly StoredAttempt[]) {
	return { number, attempts };
}

/** Three completed attempts that observed the triage skill at `digest`. */
function wave(digest: string) {
	return Array.from(
		{ length: 3 },
		() =>
			({
				completed: true,
				observed: { whole: [], excerpts: { [SKILL]: digest } },
			}) satisfies StoredAttempt,
	);
}
