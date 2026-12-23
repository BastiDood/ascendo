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

		const { value } = gradeOrder(stepsOf(names, lanes), RELATION);
		expect(value).toBe(true);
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

		const { value, rationale } = gradeOrder(stepsOf(names, lanes), RELATION);
		expect(value).toBe(false);
		expect(rationale).toContain(reason);
	});

	test('a possible early use can invalidate a confirmed sequence', () => {
		expect.assertions(1);

		const search = { tool: 'search', at: 2, lane: 1 };
		const write = { tool: 'Write', at: 3, lane: 1 };
		const early = { ...write, at: 1 };
		const { value } = gradeOrder(
			[
				{ label: '`search`', confirmed: [search], possible: [] },
				{ label: '`Write`', confirmed: [write], possible: [early] },
			],
			RELATION,
		);
		expect(value).toBeNull();
	});

	test('a possible early use cannot repair a confirmed violation in another lane', () => {
		expect.assertions(1);

		const search = { tool: 'search', at: 2, lane: 1 };
		const write = { tool: 'Write', at: 3, lane: 2 };
		const early = { ...search, at: 1 };
		const { value } = gradeOrder(
			[
				{ label: '`search`', confirmed: [search], possible: [early] },
				{ label: '`Write`', confirmed: [write], possible: [] },
			],
			RELATION,
		);
		expect(value).toBe(false);
	});
});

/** One step for each name. It matches every use of that tool in every lane. */
function stepsOf(names: readonly string[], lanes: readonly string[]) {
	const uses = lanes.flatMap((lane, index) =>
		lane.split(' ').map((tool, at) => ({ tool, lane: index, at: at + 1 }) satisfies Use),
	);
	return names.map(name => ({
		label: `\`${name}\``,
		confirmed: uses.filter(({ tool }) => tool === name),
		possible: [],
	}));
}
