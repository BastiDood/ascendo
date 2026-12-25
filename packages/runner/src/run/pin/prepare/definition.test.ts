import type { ExcerptId } from '@ascendo/core/harness';
import { assertion, database, pass, skill } from '@ascendo/core/presets';
import type { Writable } from 'type-fest';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { ServerDatabase } from '#run/database.ts';
import { discoveredCheck } from '#run/discover/check.fixture.ts';
import type { Case, CodeCheck, Judge, NamedGrader, Turn } from '#run/discover/index.ts';
import { codeDigests, judgeDigests } from '#run/grade/index.ts';
import type { Server } from '#run/servers/index.ts';
import type { Settings } from '#run/settings.ts';

import { caseDefinition, turnDefinitions } from './definition.ts';

const DOCS = serverOf('docs');
const TRACKER = serverOf('tracker');

const SETTINGS = {
	concurrency: 1,
	votes: 5,
	run: { harness: 'stub', runtime: 'stub', settings: {} },
	judge: { harness: 'stub', runtime: 'stub', settings: {} },
};
const SCORING = {
	weight: 1,
	zeroOnFailure: false,
	reliability: null,
	resolution: null,
	comparisons: { minPassRateChange: null, maxPassRateDrop: null, maxEffectDrop: null },
};
const { used } = skill({ name: 'refund' });
const CHECK = {
	id: 'answer.ts',
	grader: { ...SCORING, cache: true, check: discoveredCheck(used) },
} satisfies NamedGrader;
const JUDGE = {
	id: 'answer.md',
	frontMatter: { ...SCORING, votes: 3 },
	overrides: new Map([['stub', {}]]),
	rubric: 'Does the answer cite the docs?',
} satisfies Judge;

describe(caseDefinition, () => {
	test('ignores Judge file edits that preserve the effective Vote and scoring inputs', async () => {
		expect.assertions(1);
		const original = await definitionOf({ judges: [JUDGE] });
		const edited = await definitionOf({
			files: 'different front matter',
			settings: { ...SETTINGS, votes: 3 },
			judges: [
				{
					...JUDGE,
					frontMatter: {
						...JUDGE.frontMatter,
						reliability: {
							policy: 'maxFailureRate',
							limit: { failures: 1, per: 3 },
							source: '+config.ts',
						},
						resolution: {
							policy: 'minResolutionRate',
							limit: { resolved: 1, per: 2 },
							source: '+config.ts',
						},
						comparisons: {
							...SCORING.comparisons,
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
			JUDGE,
			{ ...JUDGE, id: 'renamed.md' },
			{ ...JUDGE, rubric: 'Does the answer link the docs?' },
			{ ...JUDGE, frontMatter: { ...JUDGE.frontMatter, votes: 5 } },
			{ ...JUDGE, overrides: new Map([['stub', { effort: 'high' }]]) },
		];
		const definitions = await Promise.all([
			...judges.map(async item => await definitionOf({ judges: [item] })),
			definitionOf({
				judges: [JUDGE],
				settings: {
					...SETTINGS,
					judge: { harness: 'stub', runtime: 'stub', settings: { model: 'other' } },
				},
			}),
			definitionOf({
				judges: [{ ...JUDGE, overrides: new Map([['other', {}]]) }],
				settings: {
					...SETTINGS,
					judge: { harness: 'other', runtime: 'other', settings: {} },
				},
			}),
		]);
		const { size } = new Set(definitions);
		expect(size).toBe(definitions.length);
	});

	test('covers weight and zeroOnFailure separately for each Grader', async () => {
		expect.assertions(1);
		const definitions = await Promise.all([
			definitionOf({ graders: [CHECK], judges: [JUDGE] }),
			...[{ weight: 0 }, { zeroOnFailure: true }].flatMap(change => [
				definitionOf({
					graders: [{ ...CHECK, grader: { ...CHECK.grader, ...change } }],
					judges: [JUDGE],
				}),
				definitionOf({
					graders: [CHECK],
					judges: [{ ...JUDGE, frontMatter: { ...JUDGE.frontMatter, ...change } }],
				}),
			]),
		]);
		const { size } = new Set(definitions);
		expect(size).toBe(definitions.length);
	});

	test('ignores enforcement while retaining each cached check dependency', async () => {
		expect.assertions(2);
		const other = { ...CHECK, id: 'other.ts' };
		const mixed = { graders: [CHECK, other], judges: [JUDGE] };
		const original = await definitionOf(mixed);
		const edited = await definitionOf({
			...mixed,
			graders: [
				{
					...CHECK,
					grader: {
						...CHECK.grader,
						reliability: {
							policy: 'maxFailureRate',
							limit: { failures: 1, per: 3 },
							source: '+config.ts',
						},
						resolution: {
							policy: 'minResolutionRate',
							limit: { resolved: 1, per: 2 },
							source: '+config.ts',
						},
						comparisons: {
							...SCORING.comparisons,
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
		const uncached = { id: 'read.ts', grader: { ...CHECK.grader, cache: false } };
		const mixed = { graders: [CHECK, uncached], judges: [JUDGE] };
		const original = await definitionOf(mixed);
		const changed = await definitionOf({ ...mixed, files: 'different front matter' });
		expect(changed).not.toBe(original);
	});

	test('the same Evidence selection in another order preserves the definition', async () => {
		expect.assertions(1);

		const docs = database('docs');
		const tracker = database('tracker');
		const definitions = await Promise.all(
			[
				{ docs, tracker },
				{ tracker, docs },
			].map(async selection => {
				const check = discoveredCheck(assertion(selection, () => pass('Enough Evidence.')));
				const grader = { ...CHECK.grader, check };
				return await definitionOf({
					set: [DOCS, TRACKER],
					graders: [{ ...CHECK, grader }],
				});
			}),
		);
		const [first, second] = definitions;
		expect(first).toBe(second);
	});

	test('covers effective Evidence sources with and without individual score digests', async () => {
		expect.assertions(3);
		const original = {
			...CHECK,
			grader: {
				...CHECK.grader,
				check: discoveredCheck(
					assertion({ db: database('docs') }, () => pass('Enough Evidence.')),
				),
			},
		};
		const changed = {
			...original,
			grader: {
				...original.grader,
				check: discoveredCheck(
					assertion({ db: database('tracker') }, () => pass('Enough Evidence.')),
				),
			},
		};
		const set = [DOCS, TRACKER];
		const [cached, newCached, uncached, newUncached, turn, newTurn] = await Promise.all([
			definitionOf({ set, graders: [original] }),
			definitionOf({ set, graders: [changed] }),
			definitionOf({
				set,
				graders: [{ ...original, grader: { ...original.grader, cache: false } }],
			}),
			definitionOf({
				set,
				graders: [{ ...changed, grader: { ...changed.grader, cache: false } }],
			}),
			definitionOf({ set, turnGraders: [original] }),
			definitionOf({ set, turnGraders: [changed] }),
		]);
		expect(newCached).not.toBe(cached);
		expect(newUncached).not.toBe(uncached);
		expect(newTurn).not.toBe(turn);
	});

	test('the Triggers of a Turn leave the definition of a Case after it unchanged', async () => {
		expect.assertions(1);
		const skill = { plugin: 'docs', kind: 'skill', name: 'find' } as const;
		const [original, edited] = await Promise.all([
			definitionOf({ turnGraders: [] }),
			definitionOf({
				turnGraders: [],
				turnTriggers: {
					checked: ['skill'],
					expected: [{ ...skill, excerpts: new Map<string, ExcerptId>() }],
				},
			}),
		]);
		expect(edited).toBe(original);
	});

	test('covers the full Server Set independently of other Fake Servers', async () => {
		expect.assertions(5);
		const withCode = { graders: [CHECK] };
		const [original, same, code, trace, outside, inside, wider] = await Promise.all([
			definitionOf({ judges: [JUDGE] }),
			definitionOf({ judges: [JUDGE], trackerTool: 'lookup' }),
			definitionOf(withCode),
			definitionOf({ ...withCode, trackerTool: 'lookup' }),
			definitionOf({ ...withCode, trackerDigest: '2' }),
			definitionOf({ ...withCode, docsDigest: '2' }),
			definitionOf({ ...withCode, set: [DOCS, TRACKER] }),
		]);
		expect(same).toBe(original);
		expect(trace).toBe(code);
		expect(outside).toBe(code);
		expect(inside).not.toBe(code);
		expect(wider).not.toBe(code);
	});
});

interface Inputs extends Partial<Pick<Case, 'graders' | 'judges'>> {
	readonly turnGraders?: readonly CodeCheck[];
	readonly turnTriggers?: Turn['triggers'];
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
	turnGraders,
	turnTriggers = { checked: [], expected: [] },
	settings = SETTINGS,
	set = [DOCS],
	docsDigest = '1',
	trackerDigest = '1',
	trackerTool = 'search',
	files = 'graders',
	otherSource = 'other check and dependencies',
}: Inputs) {
	const world = set.map(server => ({ server, inserts: [], tools: [] }));
	const evalCase: Writable<Case> = {
		id: 'a',
		directory: '+cases/a',
		prompt: 'Find the docs.',
		overrides: new Map([['stub', {}]]),
		harness: new Set(['stub']),
		role: 'target',
		triggers: { checked: [], expected: [] },
		world,
		graders,
		judges,
		plugins: [],
	};
	if (typeof turnGraders !== 'undefined') {
		evalCase.continues = {
			id: 'ask',
			prompt: 'Ask for a list.',
			triggers: turnTriggers,
			directory: '+conversations/setup/ask',
			graders: turnGraders,
			judges: [],
			conversation: { id: 'setup', directory: '+conversations/setup' },
			plugins: [],
			world,
			overrides: new Map([['stub', {}]]),
		};
	}

	const suite = [
		DOCS,
		{
			...TRACKER,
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
				full: server === DOCS ? docsDigest : trackerDigest,
				handlers: new Map<string, string>(),
			},
		]),
	);
	const inputs = {
		settings,
		servers,
		judgeDigests: judgeDigests(settings.judge),
		codeDigests: codeDigests(async (_, id) =>
			typeof id === 'undefined'
				? await Promise.resolve(files)
				: await Promise.resolve(id === 'other.ts' ? otherSource : 'answer source'),
		),
		starts: new Map([[evalCase.continues?.conversation ?? evalCase, { digest: 'start' }]]),
	};
	return await caseDefinition(inputs, turnDefinitions(inputs), evalCase);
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
