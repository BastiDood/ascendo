import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { UnknownHarnessError } from './harnesses.ts';
import {
	InvalidOverridesError,
	JudgeFields,
	parsePrompt,
	resolveHarnesses,
} from './parse/index.ts';

const CLAUDE = {
	id: 'claude',
	overrides: z.strictObject({ effort: z.string().toLowerCase().exactOptional() }),
};
const CODEX = { ...CLAUDE, id: 'codex' };
const harnesses = [CLAUDE, CODEX];

describe(resolveHarnesses, () => {
	test.for([
		{ fields: {}, ids: ['claude', 'codex'], expected: [] },
		{ fields: { harness: { claude: {} } }, ids: ['claude'], expected: [['claude', {}]] },
		{
			fields: { harness: { claude: { effort: 'HIGH' } } },
			ids: ['claude'],
			expected: [['claude', { effort: 'high' }]],
		},
		{
			fields: { harness: { claude: { effort: 'high' }, codex: {} } },
			ids: ['claude', 'codex'],
			expected: [
				['claude', { effort: 'high' }],
				['codex', {}],
			],
		},
	])('selects Case Harnesses and resolves overrides %o', async ({ fields, ids, expected }) => {
		expect.assertions(2);
		const { harness } = parsePrompt({ role: 'target', ...fields });
		const { selected, overrides } = await resolveHarnesses('a.md', harness, harnesses);
		expect(selected.values().toArray()).toStrictEqual(ids);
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
			const { overrides } = await resolveHarnesses('a.md', harness, [{ ...CLAUDE, id }]);
			expect(judge.votes).toBe(5);
			expect(overrides.get(id)).toStrictEqual({ effort: 'high' });
		},
	);

	test('gives an omitted constructor section no overrides', async () => {
		expect.assertions(1);
		const { overrides } = await resolveHarnesses('a.md', new Map([['claude', {}]]), [
			CLAUDE,
			{ ...CODEX, id: 'constructor' },
		]);
		expect(overrides.has('constructor')).toBe(false);
	});

	test.for(['typo', '__proto__'])(
		'rejects unknown ID %s in each kind of front matter',
		async id => {
			expect.assertions(2);
			const fields = { harness: { claude: {}, [id]: {} } };
			const parsed = [parsePrompt({ role: 'target', ...fields }), JudgeFields.parse(fields)];
			await Promise.all(
				parsed.map(async ({ harness }) => {
					await expect(resolveHarnesses('a.md', harness, harnesses)).rejects.toThrow(
						UnknownHarnessError,
					);
				}),
			);
		},
	);

	test.for([
		{ harness: [] },
		{ harness: ['claude'] },
		{ harness: {} },
		{ harness: { claude: null } },
		{ claude: {} },
	])('rejects invalid Case settings %o', fields => {
		expect.assertions(1);
		expect(() => parsePrompt({ role: 'target', ...fields })).toThrow(z.ZodError);
	});

	test('rejects a section that the Harness does not accept', async () => {
		expect.assertions(1);
		await expect(
			resolveHarnesses('+cases/a/+prompt.md', new Map([['claude', { budget: 5 }]]), [CLAUDE]),
		).rejects.toThrow(InvalidOverridesError);
	});
});
