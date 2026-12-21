import { assert, describe, expect, test } from 'vitest';

import { votePriority, planChains, type PlannedTurn } from './index.ts';

interface Turn extends PlannedTurn {
	readonly id: string;
}

const greet: Turn = { id: 'greet' };
const upload: Turn = { id: 'upload', parent: greet };

describe(planChains, () => {
	test('counts the longest continuation of a shared root beyond 1000 Turns', () => {
		expect.assertions(1);
		let turn: Turn = greet;
		for (let i = 0; i < 1001; ++i) turn = { id: String(i), parent: turn };

		const [, long] = planChains({
			cases: [
				{ judges: [], continues: turn },
				{ judges: [{ frontMatter: { votes: 1 } }], continues: turn },
			],
			conditions: ['plugin'],
		});

		assert(typeof long?.turn !== 'undefined');
		let root = long.turn;
		while (typeof root.parent !== 'undefined') root = root.parent;
		expect(root.priority).toBe(1002 + 3 + 1);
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
		expect(plain.judgeSteps).toBeLessThan(one.judgeSteps);
		expect(one.judgeSteps).toBeLessThan(many.judgeSteps);
		const parallel = planChains({ cases, conditions: ['plugin'], voteOrder: 'parallel' });
		expect(parallel[2]?.judgeSteps).toBe(one.judgeSteps);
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
		expect(first.turn.parent.parent).toBeUndefined();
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

	test.for([
		{ runs: 'sequential', voteOrder: 'first-then-parallel', expected: [9, 8, 5] },
		{ runs: 'parallel', voteOrder: 'parallel', expected: [5, 4, 2] },
	] as const)('includes Turn Judges and $runs Attempts', ({ runs, voteOrder, expected }) => {
		expect.assertions(1);
		const judges = [{ frontMatter: { votes: 3 } }];
		const checked: Turn = { ...upload, judges };
		const [chain] = planChains({
			cases: [{ judges, continues: checked }],
			conditions: ['plugin'],
			runs,
			voteOrder,
		});
		assert(typeof chain?.turn?.parent !== 'undefined');
		expect([
			chain.turn.parent.priority,
			chain.turn.priority,
			chain.turn.downstream,
		]).toStrictEqual(expected);
	});

	test('preflight ignores Case Judges and ranks each Turn Vote on its own path', () => {
		expect.assertions(6);
		const one = { frontMatter: { votes: 1 } };
		const many = { frontMatter: { votes: 3 } };
		const parent: Turn = { id: 'check', judges: [one, many] };
		const [plain, judged, branch] = planChains({
			cases: [
				{ judges: [], continues: greet },
				{ judges: [many], continues: {} },
				{ judges: [], continues: { parent } },
			],
			conditions: ['plugin'],
			preflight: true,
		});
		assert(typeof plain?.turn !== 'undefined');
		assert(typeof judged?.turn !== 'undefined');
		assert(typeof branch?.turn?.parent !== 'undefined');
		const root = branch.turn.parent;
		expect(plain.turn.priority).toBe(judged.turn.priority);
		expect(root.downstream).toBe(1);
		expect(votePriority(root, { steps: 1, remaining: 1 })).toBeLessThan(root.priority);
		expect(votePriority(root, { steps: 2, remaining: 2 })).toBeGreaterThan(root.priority);
		expect(votePriority(root, { steps: 2, remaining: 1 })).toBeGreaterThan(
			votePriority(root, { steps: 2, remaining: 2 }),
		);
		expect(branch.turn.priority).toBeGreaterThan(
			votePriority(root, { steps: 2, remaining: 1 }),
		);
	});

	test('preflight finishes a deeper Turn first within the longest Chain', () => {
		expect.assertions(3);
		const [deep, short] = planChains({
			cases: [
				{ judges: [], continues: upload },
				{ judges: [], continues: { id: 'other' } },
			],
			conditions: ['plugin'],
			preflight: true,
		});
		assert(typeof deep?.turn?.parent !== 'undefined');
		assert(typeof short?.turn !== 'undefined');
		expect(deep.turn.priority).toBeGreaterThan(deep.turn.parent.priority);
		expect(deep.turn.parent.priority).toBeGreaterThan(short.turn.priority);
		expect(deep.turn.downstream).toBe(0);
	});
});
