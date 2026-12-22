import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { UnknownHarnessError } from './harnesses.ts';
import {
	InvalidOverridesError,
	JudgeFields,
	PromptFrontMatter,
	resolveHarnesses,
	TurnFrontMatter,
} from './parse.ts';

const CLAUDE = { id: 'claude', overrides: z.strictObject({ effort: z.string().exactOptional() }) };
const CODEX = { ...CLAUDE, id: 'codex' };
const harnesses = [CLAUDE, CODEX];

describe(resolveHarnesses, () => {
	test.for([
		{ fields: {}, ids: ['claude', 'codex'], expected: {} },
		{ fields: { harness: ['claude'] }, ids: ['claude'], expected: {} },
		{
			fields: { harness: { claude: { effort: 'high' } } },
			ids: ['claude'],
			expected: { effort: 'high' },
		},
		{
			fields: { harness: { claude: { effort: 'high' }, codex: {} } },
			ids: ['claude', 'codex'],
			expected: { effort: 'high' },
		},
	])('selects Case Harnesses and resolves overrides %o', async ({ fields, ids, expected }) => {
		expect.assertions(3);
		const { harness } = PromptFrontMatter.parse({ role: 'target', ...fields });
		const { selected, overrides } = await resolveHarnesses('a.md', harnesses, harness);
		expect(selected.values().toArray()).toStrictEqual(ids);
		expect(overrides.get('claude')).toStrictEqual(expected);
		expect(overrides.get('codex')).toStrictEqual({});
	});

	test.for(['judge', 'grader', 'session', 'harness', 'role', 'constructor'])(
		'isolates the Harness ID %s from Case keys',
		async id => {
			expect.assertions(2);
			const { harness, judge } = PromptFrontMatter.parse({
				role: 'target',
				judge: { votes: 5 },
				harness: { [id]: { effort: 'high' } },
			});
			const { overrides } = await resolveHarnesses('a.md', [{ ...CLAUDE, id }], harness);
			expect(judge.votes).toBe(5);
			expect(overrides.get(id)).toStrictEqual({ effort: 'high' });
		},
	);

	test('gives an omitted constructor section empty overrides', async () => {
		expect.assertions(1);
		const { overrides } = await resolveHarnesses(
			'a.md',
			[CLAUDE, { ...CODEX, id: 'constructor' }],
			new Map([['claude', {}]]),
		);
		expect(overrides.get('constructor')).toStrictEqual({});
	});

	test.for(['typo', '__proto__'])(
		'rejects unknown ID %s in each kind of front matter',
		async id => {
			expect.assertions(3);
			const fields = { harness: { claude: {}, [id]: {} } };
			const parsed = [
				PromptFrontMatter.parse({ role: 'target', ...fields }),
				TurnFrontMatter.parse(fields),
				JudgeFields.parse(fields),
			];
			await Promise.all(
				parsed.map(async ({ harness }) => {
					await expect(resolveHarnesses('a.md', harnesses, harness)).rejects.toThrow(
						UnknownHarnessError,
					);
				}),
			);
		},
	);

	test.for([{ harness: [] }, { harness: {} }, { harness: { claude: null } }, { claude: {} }])(
		'rejects invalid Case settings %o',
		fields => {
			expect.assertions(1);
			expect(() => PromptFrontMatter.parse({ role: 'target', ...fields })).toThrow(
				z.ZodError,
			);
		},
	);

	test('allows only maps of overrides on Turns and Judges', () => {
		expect.assertions(2);
		const fields = { harness: ['claude'] };
		expect(() => TurnFrontMatter.parse(fields)).toThrow(z.ZodError);
		expect(() => JudgeFields.parse(fields)).toThrow(z.ZodError);
	});

	test('rejects a section that the Harness does not accept', async () => {
		expect.assertions(1);
		await expect(
			resolveHarnesses('+cases/a/+prompt.md', [CLAUDE], new Map([['claude', { budget: 5 }]])),
		).rejects.toThrow(InvalidOverridesError);
	});
});
