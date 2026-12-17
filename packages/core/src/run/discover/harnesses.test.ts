import type { Except } from 'type-fest';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import type { Harness } from '#adapter/harness.ts';
import { skillUsed } from '#presets/index.ts';

import {
	checkHarnessIds,
	selectHarnesses,
	DuplicateHarnessError,
	judgesOf,
	UnknownHarnessError,
} from './harnesses.ts';
import {
	ConfigModule,
	GraderModule,
	InvalidOverridesError,
	JudgeFields,
	PromptFrontMatter,
	inheritVotes,
	splitOverrides,
} from './parse.ts';

describe('grader requirements', () => {
	const check = skillUsed({ skill: 'refund', times: 0 });

	test.for([
		{},
		{ zeroOnFailure: true },
		{ propagateOnFailure: true },
		{ zeroOnFailure: true, propagateOnFailure: true },
	])('shares the failure settings %o across Graders', settings => {
		expect.assertions(2);
		const expected = { zeroOnFailure: false, propagateOnFailure: false, ...settings };
		const { default: grader } = GraderModule.parse({ default: { ...settings, check } });
		expect(grader).toMatchObject(expected);
		expect(JudgeFields.parse(settings)).toMatchObject(expected);
	});

	test.for([
		{ required: true },
		{ required: 'run' },
		{ zeroOnFailure: 1 },
		{ propagateOnFailure: 'true' },
	])('rejects invalid settings %o', settings => {
		expect.assertions(2);
		expect(() => GraderModule.parse({ default: { ...settings, check } })).toThrow(z.ZodError);
		expect(() => JudgeFields.parse(settings)).toThrow(z.ZodError);
	});
});
describe('suite defaults', () => {
	const harness = harnessOf('stub');

	test('distinguishes an empty Server Set from an omitted selection', () => {
		expect.assertions(2);
		const { default: all } = ConfigModule.parse({ default: { harness } });
		const { default: none } = ConfigModule.parse({ default: { harness, servers: [] } });

		expect(all.servers).toBeUndefined();
		expect(none.servers).toStrictEqual([]);
	});

	test('caps full at five Runs per Condition unless the Suite sets its own limit', () => {
		expect.assertions(2);
		const { default: config } = ConfigModule.parse({ default: { harness } });
		const { default: custom } = ConfigModule.parse({ default: { harness, maxRuns: 10 } });

		expect(config.maxRuns).toBe(5);
		expect(custom.maxRuns).toBe(10);
	});

	test.for([
		{ suite: {}, prompt: {}, judge: {}, expected: 3 },
		{ suite: { votes: 1 }, prompt: {}, judge: {}, expected: 1 },
		{ suite: { votes: 1 }, prompt: { votes: 5 }, judge: {}, expected: 5 },
		{
			suite: { votes: 1 },
			prompt: { votes: 5, after: 'intake/greet' },
			judge: {},
			expected: 5,
		},
		{ suite: { votes: 1 }, prompt: { votes: 5 }, judge: { votes: 2 }, expected: 2 },
	])(
		'resolves the Vote count from the nearest setting %o',
		({ suite, prompt, judge, expected }) => {
			expect.assertions(1);
			const { default: config } = ConfigModule.parse({ default: { harness, ...suite } });
			const fields = PromptFrontMatter.parse({ role: 'target', ...prompt });
			const frontMatter = inheritVotes(config, fields);
			const { votes } = inheritVotes(frontMatter, JudgeFields.parse(judge));

			expect(votes).toBe(expected);
		},
	);

	test.for([0, -1, 1.5, '1', null])('rejects %j as a Vote count at every level', votes => {
		expect.assertions(3);

		expect(() => ConfigModule.parse({ default: { harness, votes } })).toThrow('votes');
		expect(() => PromptFrontMatter.parse({ role: 'target', votes })).toThrow('votes');
		expect(() => JudgeFields.parse({ votes })).toThrow('votes');
	});
});

describe(checkHarnessIds, () => {
	test('rejects two harnesses with one ID', () => {
		expect.assertions(2);

		expect(() => checkHarnessIds([harnessOf('claude'), harnessOf('codex')])).not.toThrow(
			z.ZodError,
		);
		expect(() => checkHarnessIds([harnessOf('claude'), harnessOf('claude')])).toThrow(
			DuplicateHarnessError,
		);
	});
});

describe(selectHarnesses, () => {
	test('selects every configured Harness unless the Case restricts the list', () => {
		expect.assertions(2);
		const ids = new Set(['claude', 'codex']);
		expect([...selectHarnesses('Case a', void 0, ids)]).toStrictEqual(['claude', 'codex']);
		expect([...selectHarnesses('Case a', ['codex'], ids)]).toStrictEqual(['codex']);
	});

	test('rejects a harness that the suite does not run', () => {
		expect.assertions(1);

		expect(() => selectHarnesses('Case a', ['codex'], new Set(['claude']))).toThrow(
			UnknownHarnessError,
		);
	});
});

describe(judgesOf, () => {
	test('rejects an agent setting in the front matter of a judge', async () => {
		expect.assertions(1);

		const judge = {
			...harnessOf('judge'),
			voting: { settings: {}, overrides: z.strictObject({}) },
		};
		const harness = { ...harnessOf('agent'), judge };
		await expect(
			splitOverrides({ judge: { tools: [] } }, judgesOf([harness]), 'vote.md'),
		).rejects.toThrow(InvalidOverridesError);
	});

	test('gives each judge harness once, the harness itself where it names none', () => {
		expect.assertions(1);

		const opus = harnessOf('opus');
		const judges = judgesOf([
			{ ...harnessOf('claude'), judge: opus },
			{ ...harnessOf('codex'), judge: opus },
			harnessOf('solo'),
		]);

		expect(judges.map(({ id }) => id)).toStrictEqual(['opus', 'solo']);
	});
});

const STUB = {
	runtime: 'stub',
	settings: {},
	overrides: { '~standard': { version: 1, vendor: 'stub', validate: () => ({ value: {} }) } },
	version: async () => await Promise.resolve('1.0.0'),
	scope: () => ({ excerpts: [], executes: false, roots: [] }),
	start() {
		throw new TypeError('No session starts in this test.');
	},
} satisfies Except<Harness, 'id'>;

/** A stub harness is a plain object because `Harness` is plain data that `+config.ts` passes. */
// oxlint-disable-next-line slopstopper/prefer-class-over-factory
function harnessOf(id: string) {
	return { ...STUB, id } satisfies Harness;
}
