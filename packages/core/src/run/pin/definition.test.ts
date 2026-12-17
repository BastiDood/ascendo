import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { ServerDatabase } from '#run/database.ts';
import type { Case, Judge, NamedGrader } from '#run/discover/index.ts';
import { codeDigests, judgeDigests } from '#run/grade/index.ts';
import type { Server } from '#run/servers/index.ts';
import type { Settings } from '#run/settings.ts';

import { caseDefinition } from './definition.ts';

const docs = serverOf('docs');
const tracker = serverOf('tracker');

const SETTINGS = {
	concurrency: 1,
	votes: 5,
	run: { harness: 'stub', settings: {} },
	judge: { harness: 'stub', settings: {} },
};
const scoring = {
	weight: 1,
	zeroOnFailure: false,
	maxFailureRate: null,
	limitSource: null,
	comparisons: { minPassRateChange: null, maxPassRateDrop: null, maxEffectDrop: null },
};
const check = {
	id: 'answer.ts',
	grader: { ...scoring, cache: true, check: async () => await Promise.resolve({ score: 1 }) },
} satisfies NamedGrader;
const judge = {
	id: 'answer.md',
	frontMatter: { ...scoring, votes: 3 },
	overrides: new Map([['stub', {}]]),
	rubric: 'Does the answer cite the docs?',
} satisfies Judge;

describe(caseDefinition, () => {
	test('ignores Judge file edits that preserve the effective Vote and scoring inputs', async () => {
		expect.assertions(1);
		const original = await definitionOf({ judges: [judge] });
		const edited = await definitionOf({
			files: 'different front matter',
			settings: { ...SETTINGS, votes: 3 },
			judges: [
				{
					...judge,
					frontMatter: {
						...judge.frontMatter,
						maxFailureRate: { failures: 1, per: 3 },
						limitSource: '+config.ts',
						comparisons: {
							...scoring.comparisons,
							maxPassRateDrop: { source: '+config.ts', limit: { passes: 1, per: 7 } },
						},
					},
					overrides: new Map([
						['stub', {}],
						['other', { effort: 'high' }],
					]),
				},
			],
		});
		expect(edited).toBe(original);
	});

	test('distinguishes the inputs to each Judge and the active judge Harness', async () => {
		expect.assertions(1);
		const judges = [
			judge,
			{ ...judge, id: 'renamed.md' },
			{ ...judge, rubric: 'Does the answer link the docs?' },
			{ ...judge, frontMatter: { ...judge.frontMatter, votes: 5 } },
			{ ...judge, overrides: new Map([['stub', { effort: 'high' }]]) },
		];
		const definitions = await Promise.all([
			...judges.map(async item => await definitionOf({ judges: [item] })),
			definitionOf({
				judges: [judge],
				settings: { ...SETTINGS, judge: { harness: 'stub', settings: { model: 'other' } } },
			}),
			definitionOf({
				judges: [{ ...judge, overrides: new Map([['other', {}]]) }],
				settings: { ...SETTINGS, judge: { harness: 'other', settings: {} } },
			}),
		]);
		const { size } = new Set(definitions);
		expect(size).toBe(definitions.length);
	});

	test('covers weight and zeroOnFailure separately for each Grader', async () => {
		expect.assertions(1);
		const definitions = await Promise.all([
			definitionOf({ graders: [check], judges: [judge] }),
			...[{ weight: 0 }, { zeroOnFailure: true }].flatMap(change => [
				definitionOf({
					graders: [{ ...check, grader: { ...check.grader, ...change } }],
					judges: [judge],
				}),
				definitionOf({
					graders: [check],
					judges: [{ ...judge, frontMatter: { ...judge.frontMatter, ...change } }],
				}),
			]),
		]);
		const { size } = new Set(definitions);
		expect(size).toBe(definitions.length);
	});

	test('ignores enforcement while retaining each cached check dependency', async () => {
		expect.assertions(2);
		const other = { ...check, id: 'other.ts' };
		const mixed = { graders: [check, other], judges: [judge] };
		const original = await definitionOf(mixed);
		const edited = await definitionOf({
			...mixed,
			graders: [
				{
					...check,
					grader: {
						...check.grader,
						maxFailureRate: { failures: 1, per: 3 },
						limitSource: '+config.ts',
						comparisons: {
							...scoring.comparisons,
							maxEffectDrop: { source: '+config.ts', limit: { passes: 5, per: 4 } },
						},
					},
				},
				other,
			],
			files: 'equivalent Judge front matter',
		});
		const changed = await definitionOf({ ...mixed, otherSource: 'changed import' });
		expect(edited).toBe(original);
		expect(changed).not.toBe(original);
	});

	test('keeps raw Judge files when any Code Grader can read them', async () => {
		expect.assertions(1);
		const uncached = { id: 'read.ts', grader: { ...check.grader, cache: false } };
		const mixed = { graders: [check, uncached], judges: [judge] };
		const original = await definitionOf(mixed);
		const changed = await definitionOf({ ...mixed, files: 'different front matter' });
		expect(changed).not.toBe(original);
	});

	test('covers the full Server Set and only the trace outside it', async () => {
		expect.assertions(5);
		const withCode = { graders: [check] };
		const [original, same, code, trace, outside, inside, wider] = await Promise.all([
			definitionOf({ judges: [judge] }),
			definitionOf({ judges: [judge], trackerTool: 'lookup' }),
			definitionOf(withCode),
			definitionOf({ ...withCode, trackerTool: 'lookup' }),
			definitionOf({ ...withCode, trackerDigest: '2' }),
			definitionOf({ ...withCode, docsDigest: '2' }),
			definitionOf({ ...withCode, set: [docs, tracker] }),
		]);
		expect(same).toBe(original);
		expect(trace).not.toBe(code);
		expect(outside).toBe(code);
		expect(inside).not.toBe(code);
		expect(wider).not.toBe(code);
	});
});

interface Inputs extends Partial<Pick<Case, 'graders' | 'judges'>> {
	readonly settings?: Settings;
	readonly set?: readonly Server[];
	readonly docsDigest?: string;
	readonly trackerDigest?: string;
	readonly trackerTool?: string;
	readonly files?: string;
	readonly otherSource?: string;
}

async function definitionOf({
	graders = [],
	judges = [],
	settings = SETTINGS,
	set = [docs],
	docsDigest = '1',
	trackerDigest = '1',
	trackerTool = 'search',
	files = 'graders',
	otherSource = 'other check and dependencies',
}: Inputs) {
	const evalCase = {
		id: 'a',
		directory: '+cases/a',
		prompt: 'Find the docs.',
		overrides: new Map([['stub', {}]]),
		harness: new Set(['stub']),
		role: 'target',
		triggers: [],
		world: set.map(server => ({ server, inserts: [], tools: [] })),
		graders,
		judges,
		plugins: [],
	} satisfies Case;
	const suite = [
		docs,
		{
			...tracker,
			tools: [
				{
					name: trackerTool,
					manifest: '+tool.ts',
					handler: '+handler.ts',
					tool: {
						description: 'Find issues',
						input: z.object({}),
						handler: () => 'None',
					},
				},
			],
		},
	];
	const servers = new Map(
		suite.map(server => [
			server.id,
			{
				server,
				digest: 'catalog',
				full: server === docs ? docsDigest : trackerDigest,
				handlers: new Map<string, string>(),
			},
		]),
	);
	return await caseDefinition(
		{
			settings,
			servers,
			judgeDigests: judgeDigests(settings.judge),
			codeDigests: codeDigests(servers, async (_, id) =>
				typeof id === 'undefined'
					? await Promise.resolve(files)
					: await Promise.resolve(id === 'other.ts' ? otherSource : 'answer source'),
			),
			starts: new Map([[evalCase, { digest: 'start' }]]),
		},
		evalCase,
	);
}

function serverOf(id: string) {
	return {
		id,
		schema: {},
		stateful: false,
		tools: [],
		database: new ServerDatabase({}),
	} satisfies Server;
}
