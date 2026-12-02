import { describe, expect, test } from 'vitest';

import { planJobs, type PlannedTurn } from './index.ts';

interface Turn extends PlannedTurn {
	readonly id: string;
}

const greet: Turn = { id: 'greet' };
const upload: Turn = { id: 'upload', parent: greet };

describe(planJobs, () => {
	test('plans every attempt of every condition', () => {
		expect.assertions(1);

		const attempts = planJobs({
			cases: [{ id: 'a', judges: [] }],
			conditions: ['plugin', 'baseline'],
			runs: 2,
		});

		expect(attempts.map(({ condition, attempt }) => `${condition}:${attempt}`)).toStrictEqual([
			'plugin:1',
			'plugin:2',
			'baseline:1',
			'baseline:2',
		]);
	});

	test('links each attempt to one job per turn, which links to the job of its parent', () => {
		expect.assertions(4);

		const [first, second] = planJobs({
			cases: [
				{ id: 'a', judges: [], continues: upload },
				{ id: 'b', judges: [], continues: upload },
			],
			runs: 1,
			conditions: ['plugin'],
		});

		expect(first?.turn).toBe(second?.turn);
		expect(first?.turn?.turn).toBe(upload);
		expect(first?.turn?.parent?.turn).toBe(greet);
		expect([first?.turn?.depth, first?.turn?.parent?.depth]).toStrictEqual([2, 1]);
	});

	test('each condition has its own turn jobs', () => {
		expect.assertions(1);

		const [plugin, baseline] = planJobs({
			cases: [{ id: 'a', judges: [], continues: upload }],
			runs: 1,
			conditions: ['plugin', 'baseline'],
		});

		expect(plugin?.turn).not.toBe(baseline?.turn);
	});

	test('the longest chain starts first, and the deeper session wins a tie', () => {
		expect.assertions(1);

		const [deep, flat] = planJobs({
			cases: [
				{ id: 'deep', judges: [{}], continues: upload },
				{ id: 'flat', judges: [] },
			],
			runs: 1,
			conditions: ['plugin'],
		});

		const order = [
			{ id: 'greet', priority: deep?.turn?.parent?.priority },
			{ id: 'upload', priority: deep?.turn?.priority },
			{ id: 'deep', priority: deep?.priority },
			{ id: 'deep vote', priority: deep?.votePriority },
			{ id: 'flat', priority: flat?.priority },
			{ id: 'flat vote', priority: flat?.votePriority },
		]
			.toSorted(({ priority: a = 0 }, { priority: b = 0 }) => b - a)
			.map(({ id }) => id);

		expect(order).toStrictEqual(['deep vote', 'deep', 'upload', 'greet', 'flat vote', 'flat']);
	});
});
