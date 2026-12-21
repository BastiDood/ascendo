import { assert, describe, expect, test } from 'vitest';

import type { Condition } from '#run/condition.ts';

import { attemptsOf, planChains, type PlannedCase, type PlannedTurn } from './index.ts';

interface Turn extends PlannedTurn {
	readonly id: string;
}

const greet: Turn = { id: 'greet' };
const upload: Turn = { id: 'upload', parent: greet };

describe(attemptsOf, () => {
	test('plans every attempt of every condition', () => {
		expect.assertions(1);

		const attempts = planJobs([{ id: 'a', judges: [] }], ['baseline', 'plugin'], 2);

		expect(attempts.map(({ condition, attempt }) => `${condition}:${attempt}`)).toStrictEqual([
			'baseline:1',
			'baseline:2',
			'plugin:1',
			'plugin:2',
		]);
	});

	test('a later wave continues the attempt numbers and shares the turn jobs of the first wave', () => {
		expect.assertions(2);

		const chains = planChains({
			cases: [{ id: 'a', judges: [], continues: upload }],
			conditions: ['plugin'],
		});
		const [first] = attemptsOf(chains, { first: 1, last: 2 });
		const later = attemptsOf(chains, { first: 3, last: 5 });
		const [next] = later;
		assert(typeof next?.turn !== 'undefined');
		assert(typeof first?.turn !== 'undefined');

		expect(later.map(({ attempt }) => attempt)).toStrictEqual([3, 4, 5]);
		// The recordings are memoized by the turn job. A new job would thus record the turn again.
		expect(next.turn).toBe(first.turn);
	});
});

describe(planChains, () => {
	test('counts the longest dependent sequence of Votes across Judges', () => {
		expect.assertions(4);
		const single = { frontMatter: { votes: 1 } };
		const multiple = { frontMatter: { votes: 3 } };
		const cases = [{ judges: [] }, { judges: [single] }, { judges: [single, multiple] }];
		const [plain, one, many] = planChains({ cases, conditions: ['plugin'] });
		assert(typeof plain !== 'undefined');
		assert(typeof one !== 'undefined');
		assert(typeof many !== 'undefined');
		expect(plain.priority).toBeLessThan(one.priority);
		expect(one.priority).toBeLessThan(many.priority);
		const parallel = planChains({ cases, conditions: ['plugin'], voteOrder: 'parallel' });
		expect(parallel[2]?.priority).toBe(one.priority);
		expect(parallel[2]?.voteOrder).toBe('parallel');
	});

	test('links each attempt to one job per turn, which links to the job of its parent', () => {
		expect.assertions(4);

		const [first, second] = planJobs(
			[
				{ id: 'a', judges: [], continues: upload },
				{ id: 'b', judges: [], continues: upload },
			],
			['plugin'],
			1,
		);

		assert(typeof first?.turn?.parent !== 'undefined');
		assert(typeof second?.turn !== 'undefined');

		expect(first.turn).toBe(second.turn);
		expect(first.turn.turn).toBe(upload);
		expect(first.turn.parent.turn).toBe(greet);
		expect([first.turn.depth, first.turn.parent.depth]).toStrictEqual([2, 1]);
	});

	test('each condition has its own turn jobs', () => {
		expect.assertions(1);

		const [baseline, plugin] = planJobs(
			[{ id: 'a', judges: [], continues: upload }],
			['baseline', 'plugin'],
			1,
		);

		assert(typeof baseline?.turn !== 'undefined');
		assert(typeof plugin?.turn !== 'undefined');

		expect(baseline.turn).not.toBe(plugin.turn);
	});

	test('the longest chain starts first and the deeper session wins a tie', () => {
		expect.assertions(1);

		const [deep, flat] = planJobs(
			[
				{ id: 'deep', judges: [{ frontMatter: { votes: 3 } }], continues: upload },
				{ id: 'flat', judges: [] },
			],
			['plugin'],
			1,
		);

		assert(typeof flat !== 'undefined');
		assert(typeof deep?.turn?.parent !== 'undefined');

		const order = [
			{ id: 'greet', priority: deep.turn.parent.priority },
			{ id: 'upload', priority: deep.turn.priority },
			{ id: 'deep', priority: deep.priority },
			{ id: 'deep vote', priority: deep.votePriority },
			{ id: 'flat', priority: flat.priority },
			{ id: 'flat vote', priority: flat.votePriority },
		]
			.toSorted(({ priority: a }, { priority: b }) => b - a)
			.map(({ id }) => id);

		expect(order).toStrictEqual(['deep vote', 'deep', 'upload', 'greet', 'flat vote', 'flat']);
	});
});

/** The attempts 1 to `runs` of every chain of `cases`. */
function planJobs<Case extends PlannedCase>(
	cases: readonly Case[],
	conditions: readonly Condition[],
	runs: number,
) {
	return attemptsOf(planChains({ cases, conditions }), { first: 1, last: runs });
}
