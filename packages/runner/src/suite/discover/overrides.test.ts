import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { UnknownHarnessError } from './harnesses.ts';
import {
	InvalidOverridesError,
	JudgeFields,
	parsePrompt,
	resolveOverrides,
} from './parse/index.ts';

const CLAUDE = {
	id: 'claude',
	overrides: z.strictObject({ effort: z.string().toLowerCase().exactOptional() }),
};
const CODEX = { ...CLAUDE, id: 'codex' };
const harnesses = [CLAUDE, CODEX];

describe(resolveOverrides, () => {
	test.for([
		{ fields: {}, expected: [] },
		{ fields: { harness: {} }, expected: [] },
		{
			fields: { harness: { claude: { effort: 'HIGH' } } },
			expected: [['claude', { effort: 'high' }]],
		},
		{
			fields: { harness: { claude: { effort: 'high' }, codex: {} } },
			expected: [
				['claude', { effort: 'high' }],
				['codex', {}],
			],
		},
	])('resolves the overrides of a Case %o', async ({ fields, expected }) => {
		expect.assertions(1);
		const { harness } = parsePrompt({ role: 'target', ...fields });
		const overrides = await resolveOverrides('a.md', harness, harnesses);
		expect(overrides.entries().toArray()).toStrictEqual(expected);
	});

	test.for(['judge', 'grader', 'session', 'harness', 'role', 'constructor'])(
		'isolates the Harness ID %s from Case keys',
		async id => {
			expect.assertions(2);
			const { harness, judge } = parsePrompt({
				role: 'target',
				judge: { votes: 5 },
				harness: { [id]: { effort: 'high' } },
			});
			const overrides = await resolveOverrides('a.md', harness, [{ ...CLAUDE, id }]);
			expect(judge.votes).toBe(5);
			expect(overrides.get(id)).toStrictEqual({ effort: 'high' });
		},
	);

	test.for(['typo', 'constructor'])(
		'rejects unknown ID %s in each kind of front matter',
		async id => {
			expect.assertions(2);
			const fields = { harness: { claude: {}, [id]: {} } };
			const parsed = [parsePrompt({ role: 'target', ...fields }), JudgeFields.parse(fields)];
			await Promise.all(
				parsed.map(async ({ harness }) => {
					await expect(resolveOverrides('a.md', harness, harnesses)).rejects.toThrow(
						UnknownHarnessError,
					);
				}),
			);
		},
	);

	test.for([
		{ harness: [] },
		{ harness: ['claude'] },
		{ harness: { claude: null } },
		{ claude: {} },
	])('rejects invalid Case settings %o', fields => {
		expect.assertions(1);
		expect(() => parsePrompt({ role: 'target', ...fields })).toThrow(z.ZodError);
	});

	test('rejects a section that the Harness does not accept', async () => {
		expect.assertions(1);
		await expect(
			resolveOverrides('+cases/a/+prompt.md', new Map([['claude', { budget: 5 }]]), [CLAUDE]),
		).rejects.toThrow(InvalidOverridesError);
	});
});
