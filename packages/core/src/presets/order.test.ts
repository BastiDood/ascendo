import { describe, expect, test } from 'vitest';

import { gradeOrder } from './order.ts';

/** The use of a tool in one lane. Only the uses of one lane have an order. */
interface Use {
	readonly tool: string;
	readonly lane: number;
	readonly at: number;
}

const RELATION = {
	before: (a: Use, b: Use) => a.lane === b.lane && a.at < b.at,
	place: ({ at }: Use) => `#${at}`,
};

describe(gradeOrder, () => {
	test.for([
		[
			'other uses in between and later repeats',
			['search', 'Write', 'Edit'],
			['Read search Bash search Write Edit Write'],
		],
		[
			'a repeated step that reuses its earlier uses',
			['search', 'Write', 'search'],
			['search Write search'],
		],
		[
			'the whole order in each of two parallel lanes',
			['search', 'Write'],
			['search Write', 'search Write'],
		],
		[
			'a parallel lane that only holds a first step',
			['search', 'Write'],
			['search Write', 'search'],
		],
	] as const)('passes with %s', ([, names, lanes]) => {
		expect.assertions(1);

		const { score } = gradeOrder(stepsOf(names, lanes), 'claude', RELATION);
		expect(score).toBe(1);
	});

	test.for([
		[
			'a use that comes before the use of the step before it',
			['search', 'Write'],
			['Write search Write'],
			'The use of step 2 (`Write`) at #1 came before step 1 (`search`) at #2.',
		],
		[
			'a use that nothing orders',
			['search', 'Write'],
			['search', 'Write'],
			'Nothing shows that step 2 (`Write`) at #1 came after step 1 (`search`).',
		],
		[
			'one unordered use beside an ordered one',
			['search', 'Write'],
			['search Write', 'Write'],
			'Nothing shows that step 2',
		],
		[
			'a step without a use after the step before it',
			['search', 'Write', 'search'],
			['search search Write'],
			'No use of step 3 (`search`) after step 2 (`Write`).',
		],
		['a first step without a use', ['search'], ['Write'], 'No use of step 1 (`search`).'],
	] as const)('fails for %s', ([, names, lanes, reason]) => {
		expect.assertions(2);

		const { score, rationale } = gradeOrder(stepsOf(names, lanes), 'claude', RELATION);
		expect(score).toBe(0);
		expect(rationale).toContain(reason);
	});

	test('fails when a missing Runtime mapping would leave only one step', () => {
		expect.assertions(1);

		const steps = [{ names: ['Read'] }, ...stepsOf(['search'], ['search'])];
		expect(gradeOrder<Use>(steps, 'codex', RELATION)).toStrictEqual({
			score: 0,
			rationale: 'No tool of `codex` is mapped for step 1 (`Read`).',
		});
	});
});

/** One step for each name. It matches every use of that tool in every lane. */
function stepsOf(names: readonly string[], lanes: readonly string[]) {
	const uses = lanes.flatMap((lane, index) =>
		lane.split(' ').map((tool, at) => ({ tool, lane: index, at: at + 1 }) satisfies Use),
	);
	return names.map(name => ({
		names: [name],
		matches: uses.filter(({ tool }) => tool === name),
	}));
}
