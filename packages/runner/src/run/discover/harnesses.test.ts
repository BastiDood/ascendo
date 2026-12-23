import type { Harness } from '@ascendo/core/harness';
import { skillUsed } from '@ascendo/core/presets';
import type { Except } from 'type-fest';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import {
	checkHarnessIds,
	selectHarnesses,
	DuplicateHarnessError,
	judgesOf,
	UnknownHarnessError,
} from './harnesses.ts';
import {
	AssertionModule,
	AssertionJudgeFields,
	ConfigModule,
	GraderModule,
	GroupConfigModule,
	InvalidOverridesError,
	JudgeFields,
	parsePrompt,
	inheritGrader,
	inheritGrading,
	inheritJudge,
	resolveHarnesses,
} from './parse.ts';

describe('turn assertions', () => {
	const check = skillUsed({ skill: 'refund' });

	test.for([
		{ weight: 0 },
		{ zeroOnFailure: false },
		{ enforcement: {} },
		{ maxFailureRate: null },
		{ limitSource: null },
		{ comparisons: {} },
	])('rejects Case scoring fields %o', fields => {
		expect.assertions(2);
		expect(() => AssertionModule.parse({ default: { check, ...fields } })).toThrow(z.ZodError);
		expect(() => AssertionJudgeFields.parse(fields)).toThrow(z.ZodError);
	});

	test('accepts caching for checks and Vote counts for Judges', () => {
		expect.assertions(2);
		expect(AssertionModule.parse({ default: { check, cache: true } })).toMatchObject({
			default: { cache: true },
		});
		expect(AssertionJudgeFields.parse({ votes: 3 })).toStrictEqual({ votes: 3 });
	});
});
describe('grader requirements', () => {
	const check = skillUsed({ skill: 'refund', times: 0 });
	const harness = harnessOf('stub');

	test.for([
		{ suite: {}, prompt: {}, own: {}, zero: false, limit: null },
		{
			suite: { grader: { enforcement: { maxFailureRate: { failures: 1, per: 2 } } } },
			prompt: { grader: { enforcement: { maxFailureRate: { failures: 2, per: 6 } } } },
			own: {},
			zero: false,
			limit: { failures: 1, per: 3 },
		},
		{
			suite: { grader: { zeroOnFailure: true } },
			prompt: {},
			own: {},
			zero: true,
			limit: null,
		},
		{
			suite: { grader: { enforcement: { maxFailureRate: { failures: 0, per: 1 } } } },
			prompt: { after: 'intake/greet', grader: { zeroOnFailure: true } },
			own: {},
			zero: true,
			limit: { failures: 0, per: 1 },
		},
		{
			suite: {
				grader: {
					zeroOnFailure: true,
					enforcement: { maxFailureRate: { failures: 0, per: 1 } },
				},
			},
			prompt: { grader: { zeroOnFailure: false } },
			own: { enforcement: { maxFailureRate: null } },
			zero: false,
			limit: null,
		},
		{
			suite: { grader: { enforcement: { maxFailureRate: { failures: 0, per: 1 } } } },
			prompt: { grader: { enforcement: { maxFailureRate: null }, zeroOnFailure: true } },
			own: { zeroOnFailure: false, enforcement: { maxFailureRate: { failures: 0, per: 1 } } },
			zero: false,
			limit: { failures: 0, per: 1 },
		},
		{
			suite: {},
			prompt: { grader: { enforcement: { maxFailureRate: { failures: 0, per: 1 } } } },
			own: { zeroOnFailure: true },
			zero: true,
			limit: { failures: 0, per: 1 },
		},
	])('inherits each failure setting independently %o', ({ suite, prompt, own, zero, limit }) => {
		expect.assertions(2);
		const { default: config } = ConfigModule.parse({
			default: { harness: [harness], ...suite },
		});
		const fields = parsePrompt({ role: 'target', ...prompt });
		const frontMatter = inheritGrading(config, fields, '+prompt.md');
		const { default: grader } = GraderModule.parse({ default: { ...own, check } });
		const expected = { zeroOnFailure: zero, maxFailureRate: limit };
		expect(inheritGrader(frontMatter.grader, grader, 'check.ts')).toMatchObject(expected);
		expect(inheritJudge(frontMatter, JudgeFields.parse(own), 'reply.md')).toMatchObject(
			expected,
		);
	});

	test.for([
		{ required: true },
		{ required: 'run' },
		{ zeroOnFailure: 1 },
		{ propagateOnFailure: true },
		{ maxFailureRate: { failures: 0, per: 1 } },
		{ enforcement: null },
		{ enforcement: { maxFailureRate: false } },
		{ enforcement: { maxFailureRate: { failures: 1, per: 0 } } },
		{ enforcement: { maxFailureRate: { failures: 2, per: 1 } } },
		{ enforcement: { maxFailureRate: { failures: -1, per: 3 } } },
		{ enforcement: { maxFailureRate: { failures: 0.5, per: 3 } } },
		{ enforcement: { maxFailureRate: { failures: 1, per: 3, extra: 1 } } },
		{ enforcement: { baseline: null } },
		{ enforcement: { baseline: { maxPassRateDrop: { passes: 1, per: 2 } } } },
		{ enforcement: { baseline: { minPassRateChange: { passes: -3, per: 2 } } } },
		{ enforcement: { baseline: { minPassRateChange: { passes: 3, per: 2 } } } },
		{ enforcement: { pin: null } },
		{ enforcement: { pin: { maxPassRateDrop: { passes: -1, per: 2 } } } },
		{ enforcement: { pin: { maxPassRateDrop: { passes: 3, per: 2 } } } },
		{ enforcement: { pin: { maxEffectDrop: { passes: 3, per: 1 } } } },
		{ enforcement: { pin: { maxEffectDrop: { passes: -1, per: 1 } } } },
		{ enforcement: { pin: { maxEffectDrop: { passes: 1, per: 0 } } } },
		{ enforcement: { pin: { maxEffectDrop: { passes: 0, per: 9_007_199_254_740_992 } } } },
		{
			enforcement: {
				pin: {
					maxEffectDrop: { passes: 9_007_199_254_740_992, per: 5_000_000_000_000_000 },
				},
			},
		},
	])('rejects invalid settings %o', settings => {
		expect.assertions(5);
		expect(() =>
			ConfigModule.parse({ default: { harness: [harness], grader: settings } }),
		).toThrow(z.ZodError);
		expect(() => GroupConfigModule.parse({ default: { grader: settings } })).toThrow(
			z.ZodError,
		);
		expect(() => parsePrompt({ role: 'target', grader: settings })).toThrow(z.ZodError);
		expect(() => GraderModule.parse({ default: { ...settings, check } })).toThrow(z.ZodError);
		expect(() => JudgeFields.parse(settings)).toThrow(z.ZodError);
	});

	test('normalizes comparison boundaries and preserves declaration paths', () => {
		expect.assertions(1);
		const { default: config } = ConfigModule.parse({
			default: {
				harness: [harness],
				grader: {
					enforcement: {
						baseline: { minPassRateChange: { passes: -9, per: 9 } },
						pin: {
							maxPassRateDrop: { passes: 4, per: 4 },
							maxEffectDrop: { passes: 6, per: 3 },
						},
					},
				},
			},
		});

		expect(config.grader.comparisons).toStrictEqual({
			minPassRateChange: { source: '+config.ts', limit: { passes: -1, per: 1 } },
			maxPassRateDrop: { source: '+config.ts', limit: { passes: 1, per: 1 } },
			maxEffectDrop: { source: '+config.ts', limit: { passes: 2, per: 1 } },
		});
	});
});
describe('suite defaults', () => {
	const harness = harnessOf('stub');

	test.for([
		{ votes: 5 },
		{ plugins: [] },
		{ servers: [] },
		{ zeroOnFailure: true },
		{ maxFailureRate: { failures: 0, per: 1 } },
		{ grader: { votes: 5 } },
		{ judge: { zeroOnFailure: true } },
		{ session: { maxRuns: 10 } },
	])('rejects misplaced settings %o', fields => {
		expect.assertions(2);
		expect(() => ConfigModule.parse({ default: { harness: [harness], ...fields } })).toThrow(
			z.ZodError,
		);
		expect(() => parsePrompt({ role: 'target', ...fields })).toThrow(z.ZodError);
	});

	test('distinguishes an empty Server Set from an omitted selection', () => {
		expect.assertions(2);
		const { default: all } = ConfigModule.parse({ default: { harness: [harness] } });
		const { default: none } = ConfigModule.parse({
			default: { harness: [harness], session: { servers: [] } },
		});

		expect(all.session.servers).toBeUndefined();
		expect(none.session.servers).toStrictEqual([]);
	});

	test('only the Suite can opt into stopping on a failed Recording', () => {
		expect.assertions(4);
		const { default: defaults } = ConfigModule.parse({ default: { harness: [harness] } });
		const { default: strict } = ConfigModule.parse({
			default: { harness: [harness], stopOnRecordingFailure: true },
		});
		expect(defaults.stopOnRecordingFailure).toBe(false);
		expect(strict.stopOnRecordingFailure).toBe(true);
		expect(() =>
			ConfigModule.parse({
				default: { harness: [harness], stopOnRecordingFailure: 'false' },
			}),
		).toThrow(z.ZodError);
		expect(() => parsePrompt({ role: 'target', stopOnRecordingFailure: true })).toThrow(
			z.ZodError,
		);
	});

	test('caps full at five Runs per Condition unless the Suite sets its own limit', () => {
		expect.assertions(2);
		const { default: config } = ConfigModule.parse({ default: { harness: [harness] } });
		const { default: custom } = ConfigModule.parse({
			default: { harness: [harness], maxRuns: 10 },
		});

		expect(config.maxRuns).toBe(5);
		expect(custom.maxRuns).toBe(10);
	});

	test.for([
		{ suite: {}, prompt: {}, judge: {}, expected: 1 },
		{ suite: { judge: { votes: 3 } }, prompt: {}, judge: {}, expected: 3 },
		{ suite: { judge: { votes: 1 } }, prompt: { judge: { votes: 5 } }, judge: {}, expected: 5 },
		{
			suite: { judge: { votes: 1 } },
			prompt: { judge: { votes: 5 }, after: 'intake/greet' },
			judge: {},
			expected: 5,
		},
		{
			suite: { judge: { votes: 1 } },
			prompt: { judge: { votes: 5 } },
			judge: { votes: 2 },
			expected: 2,
		},
	])(
		'resolves the Vote count from the nearest setting %o',
		({ suite, prompt, judge, expected }) => {
			expect.assertions(1);
			const { default: config } = ConfigModule.parse({
				default: { harness: [harness], ...suite },
			});
			const fields = parsePrompt({ role: 'target', ...prompt });
			const frontMatter = inheritGrading(config, fields, '+prompt.md');
			const { votes } = inheritJudge(frontMatter, JudgeFields.parse(judge), 'reply.md');
			expect(votes).toBe(expected);
		},
	);

	test.for([0, -1, 1.5, '1', null])('rejects %j as a Vote count at every level', votes => {
		expect.assertions(3);

		expect(() =>
			ConfigModule.parse({ default: { harness: [harness], judge: { votes } } }),
		).toThrow('votes');
		expect(() => parsePrompt({ role: 'target', judge: { votes } })).toThrow('votes');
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
		expect(selectHarnesses('Case a', ids).values().toArray()).toStrictEqual([
			'claude',
			'codex',
		]);
		expect(selectHarnesses('Case a', ids, ['codex']).values().toArray()).toStrictEqual([
			'codex',
		]);
	});

	test('rejects a harness that the suite does not run', () => {
		expect.assertions(1);

		expect(() => selectHarnesses('Case a', new Set(['claude']), ['codex'])).toThrow(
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
			resolveHarnesses('vote.md', judgesOf([harness]), new Map([['judge', { tools: [] }]])),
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
	scope: () => ({ excerpts: [], startup: { commands: [], programs: [] }, roots: [] }),
	start() {
		throw new TypeError('No session starts in this test.');
	},
} satisfies Except<Harness, 'id'>;

/** A stub harness is a plain object because `Harness` is plain data that `+config.ts` passes. */
// oxlint-disable-next-line slopstopper/prefer-class-over-factory
function harnessOf(id: string) {
	return { ...STUB, id } satisfies Harness;
}
