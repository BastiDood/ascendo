import { assert, describe, expect, test } from 'vitest';

import { planChains, type PlannedTurn } from './index.ts';

interface Turn extends PlannedTurn {
	readonly id: string;
}

const greet: Turn = { id: 'greet' };
const upload: Turn = { id: 'upload', parent: greet };

describe(planChains, () => {
	test('a longer Chain outranks the deepest job of a shorter Chain beyond 1000 Turns', () => {
		expect.assertions(1);
		let turn: Turn = greet;
		for (let i = 0; i < 1001; ++i) turn = { id: String(i), parent: turn };

		const [short, long] = planChains({
			cases: [
				{ judges: [], continues: turn },
				{ judges: [{ frontMatter: { votes: 1 } }], continues: turn },
			],
			conditions: ['plugin'],
		});
		assert(typeof short !== 'undefined');
		assert(typeof long?.turn !== 'undefined');
		let root = long.turn;
		while (typeof root.parent !== 'undefined') root = root.parent;
		expect(root.priority).toBeGreaterThan(short.priority);
	});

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

		const [first, second] = planChains({
			cases: [
				{ id: 'a', judges: [], continues: upload },
				{ id: 'b', judges: [], continues: upload },
			],
			conditions: ['plugin'],
		});

		assert(typeof first?.turn?.parent !== 'undefined');
		assert(typeof second?.turn !== 'undefined');

		expect(first.turn).toBe(second.turn);
		expect(first.turn.turn).toBe(upload);
		expect(first.turn.parent.turn).toBe(greet);
		expect([first.turn.depth, first.turn.parent.depth]).toStrictEqual([2, 1]);
	});

	test('each condition has its own turn jobs', () => {
		expect.assertions(1);

		const [baseline, plugin] = planChains({
			cases: [{ id: 'a', judges: [], continues: upload }],
			conditions: ['baseline', 'plugin'],
		});
		assert(typeof baseline?.turn !== 'undefined');
		assert(typeof plugin?.turn !== 'undefined');

		expect(baseline.turn).not.toBe(plugin.turn);
	});

	test('the longest chain starts first and the deeper session wins a tie', () => {
		expect.assertions(1);

		const [deep, flat] = planChains({
			cases: [
				{ id: 'deep', judges: [{ frontMatter: { votes: 3 } }], continues: upload },
				{ id: 'flat', judges: [] },
			],
			conditions: ['plugin'],
		});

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
