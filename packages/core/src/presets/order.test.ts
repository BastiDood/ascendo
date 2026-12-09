import { describe, expect, test } from 'vitest';

import { gradeOrder } from './order.ts';

describe(gradeOrder, () => {
	test('passes with other uses in between and with later repeats', () => {
		expect.assertions(1);

		const uses = ['Read', 'search', 'Bash', 'search', 'Write', 'Edit', 'Write'];

		expect(gradeOrder(stepsOf(['search', 'Write', 'Edit'], uses), 'claude')).toStrictEqual({
			score: 1,
			rationale: 'The tool uses follow `search` -> `Write` -> `Edit`.',
		});
	});

	test('fails a use of a step before the use of the step before it', () => {
		expect.assertions(1);

		const uses = ['Write', 'search', 'Write'];

		expect(gradeOrder(stepsOf(['search', 'Write'], uses), 'claude')).toStrictEqual({
			score: 0,
			rationale:
				'The tool uses must follow `search` -> `Write`. Step 2 (`Write`) has use #1 before step 1 (`search`) at #2.',
		});
	});

	test('lets a repeated step reuse the uses of its earlier occurrence', () => {
		expect.assertions(1);

		const uses = ['search', 'Write', 'search'];

		expect(gradeOrder(stepsOf(['search', 'Write', 'search'], uses), 'claude')).toStrictEqual({
			score: 1,
			rationale: 'The tool uses follow `search` -> `Write` -> `search`.',
		});
	});

	test('fails a step without a use after the step before it', () => {
		expect.assertions(1);

		const uses = ['search', 'search', 'Write'];

		expect(gradeOrder(stepsOf(['search', 'Write', 'search'], uses), 'claude')).toStrictEqual({
			score: 0,
			rationale:
				'The tool uses must follow `search` -> `Write` -> `search`. Step 3 (`search`) has no use after step 2 (`Write`) at #3.',
		});
	});

	test('fails a first step without a use', () => {
		expect.assertions(1);

		expect(gradeOrder(stepsOf(['search'], ['Write']), 'claude')).toStrictEqual({
			score: 0,
			rationale: 'The tool uses must follow `search`. Step 1 (`search`) has no use.',
		});
	});

	test('skips a step that the Runtime has no tool for and keeps its number', () => {
		expect.assertions(2);

		const uses = ['search', 'apply_patch'];
		const steps = [stepOf('search', uses), { names: ['Write'] }, stepOf('apply_patch', uses)];

		expect(gradeOrder(steps, 'codex')).toStrictEqual({
			score: 1,
			rationale:
				'The tool uses follow `search` -> `apply_patch`. Step 2 (`Write`) has no tool for `codex`.',
		});
		expect(
			gradeOrder([stepOf('apply_patch', ['search']), { names: ['Write'] }], 'codex'),
		).toStrictEqual({
			score: 0,
			rationale:
				'The tool uses must follow `apply_patch`. Step 1 (`apply_patch`) has no use.',
		});
	});

	test('names every tool of a skipped step', () => {
		expect.assertions(1);

		expect(gradeOrder([{ names: ['Edit', 'apply_patch'] }], 'other')).toStrictEqual({
			score: 1,
			rationale: 'Step 1 (`Edit` or `apply_patch`) has no tool for `other`.',
		});
	});
});

function stepsOf(names: readonly string[], uses: readonly string[]) {
	return names.map(name => stepOf(name, uses));
}

/** A step that matches every use of the tool `name` in `uses`. */
function stepOf(name: string, uses: readonly string[]) {
	return { names: [name], matches: uses.map(used => used === name) };
}
