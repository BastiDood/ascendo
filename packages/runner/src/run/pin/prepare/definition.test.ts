import type { ExcerptId } from '@ascendo/core/harness';
import { assertion, database, pass, skill } from '@ascendo/core/presets';
import { describe, expect, test } from 'vitest';

import { ServerDatabase } from '#run/database.ts';
import { caseOf, checkOf, judgeOf, type CaseFixture } from '#run/discover/case.fixture.ts';
import { discoveredCheck } from '#run/discover/check.fixture.ts';
import type { Case, Judge, NamedGrader } from '#run/discover/index.ts';
import { codeDigests, judgeDigests } from '#run/grade/index.ts';
import type { DigestedServer } from '#run/invocation.ts';
import type { Settings } from '#run/settings.ts';

import { caseDefinition } from './definition.ts';

const DOCS = serverOf('docs');
const TRACKER = serverOf('tracker');

const SETTINGS = {
	concurrency: 1,
	votes: 5,
	run: { harness: 'stub', runtime: 'stub', settings: {} },
	judge: { harness: 'stub', runtime: 'stub', settings: {} },
};
const { used } = skill({ name: 'refund' });
const CHECK = checkOf('answer.ts', { check: discoveredCheck(used) });
const JUDGE = judgeOf('answer.md', { votes: 3 });

describe(caseDefinition, () => {
	test('ignores Judge file edits that preserve the effective Vote and scoring inputs', async () => {
		expect.assertions(1);
		const original = await definitionOf({ judges: [JUDGE] });
		const edited = await definitionOf({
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
							...CHECK.grader.comparisons,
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
							...CHECK.grader.comparisons,
							maxEffectDrop: { source: '+config.ts', limit: { passes: 5, per: 4 } },
						},
					},
				},
				other,
			],
		});
		const changed = await definitionOf({ ...mixed, otherSource: 'changed import' });
		expect(edited).toBe(original);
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
		const [cached, newCached, uncached, newUncached, before, newBefore] = await Promise.all([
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
			definitionOf({ set, before: { graders: [blocking(original)] } }),
			definitionOf({ set, before: { graders: [blocking(changed)] } }),
		]);
		expect(newCached).not.toBe(cached);
		expect(newUncached).not.toBe(uncached);
		expect(newBefore).not.toBe(before);
	});

	test('a second blocking Grader counts beside an uncached one', async () => {
		expect.assertions(1);

		const uncached = blocking({ ...CHECK, grader: { ...CHECK.grader, cache: false } });
		const other = { ...CHECK, id: 'other.ts' };
		const [one, both] = await Promise.all([
			definitionOf({ before: { graders: [uncached, other] } }),
			definitionOf({ before: { graders: [uncached, blocking(other)] } }),
		]);
		expect(one).not.toBe(both);
	});

	test('only the message and the blocking Graders of the Case before it count', async () => {
		expect.assertions(7);
		const strict = { ...JUDGE, frontMatter: { ...JUDGE.frontMatter, blockOnFailure: true } };
		const [original, triggers, grader, prompt, blocker, judge, strictJudge, overrides] =
			await Promise.all([
				definitionOf({ before: {} }),
				definitionOf({
					before: {
						triggers: {
							checked: ['skill'],
							expected: [
								{
									plugin: 'docs',
									kind: 'skill',
									name: 'find',
									excerpts: new Map<string, ExcerptId>(),
								},
							],
						},
					},
				}),
				definitionOf({ before: { graders: [CHECK] } }),
				definitionOf({ before: { prompt: 'Ask for another list.' } }),
				definitionOf({ before: { graders: [blocking(CHECK)] } }),
				definitionOf({ before: { judges: [JUDGE] } }),
				definitionOf({ before: { judges: [strict] } }),
				definitionOf({ before: { overrides: new Map([['stub', { effort: 'high' }]]) } }),
			]);
		expect(judge).toBe(original);
		expect(overrides).not.toBe(original);
		expect(strictJudge).not.toBe(original);
		expect(triggers).toBe(original);
		expect(grader).toBe(original);
		expect(prompt).not.toBe(original);
		expect(blocker).not.toBe(original);
	});

	test('covers the start and the Plugin Set', async () => {
		expect.assertions(2);
		const [original, start, plugins] = await Promise.all([
			definitionOf({ before: {} }),
			definitionOf({ before: {}, start: 'edited' }),
			definitionOf({ before: {}, plugins: ['docs'] }),
		]);
		expect(start).not.toBe(original);
		expect(plugins).not.toBe(original);
	});

	test('covers the Server Set by the full digest of each Fake Server', async () => {
		expect.assertions(3);
		const [original, common, edited, wider] = await Promise.all([
			definitionOf({}),
			definitionOf({ set: [{ ...DOCS, digest: 'edited' }] }),
			definitionOf({ set: [{ ...DOCS, full: 'edited' }] }),
			definitionOf({ set: [DOCS, TRACKER] }),
		]);
		expect(common).toBe(original);
		expect(edited).not.toBe(original);
		expect(wider).not.toBe(original);
	});
});

test('covers the outside files of the World, the Fake Servers, and only the Graders that count', async () => {
	expect.assertions(2);

	const own = { ...CHECK, id: 'own.ts' };
	const polite = { ...CHECK, id: 'polite.ts' };
	const before = { graders: [blocking(CHECK), polite] };
	const [{ external }, { external: ungraded }] = await Promise.all([
		defined({ before, graders: [own] }),
		// The digest of a Judge holds everything that it reads.
		defined({ judges: [JUDGE] }),
	]);
	expect(external).toStrictEqual(['world', 'docs/shared', 'ask/answer.ts', 'a/own.ts']);
	expect(ungraded).toStrictEqual(['world', 'docs/shared']);
});

interface Inputs {
	readonly graders?: readonly NamedGrader[];
	readonly judges?: readonly Judge[];
	/** The Case before this one. */
	readonly before?: CaseFixture;
	readonly settings?: Settings;
	readonly set?: readonly DigestedServer[];
	readonly plugins?: readonly string[];
	/** The digest of the start of the root Case. */
	readonly start?: string;
	readonly otherSource?: string;
}

async function definitionOf(inputs: Inputs) {
	const { digest } = await defined(inputs);
	return digest;
}

async function defined({
	graders = [],
	judges = [],
	before,
	settings = SETTINGS,
	set = [DOCS],
	plugins = [],
	start = 'start',
	otherSource = 'other check and dependencies',
}: Inputs) {
	const world = set.map(({ server }) => ({ server, inserts: [], tools: [] }));
	const shared = { world, plugins, overrides: new Map([['stub', {}]]) };
	const own = { ...shared, id: 'a', prompt: 'Find the docs.', graders, judges };
	const evalCase: Case =
		typeof before === 'undefined'
			? caseOf(own)
			: caseOf({ ...own, after: caseOf({ ...shared, id: 'ask', ...before }) });

	const inputs = {
		settings,
		servers: new Map(set.map(each => [each.server.id, each])),
		judgeDigests: judgeDigests(settings.judge),
		codeDigests: codeDigests(
			async ({ id: owner }, { id }) =>
				await Promise.resolve({
					digest: id === 'other.ts' ? otherSource : 'answer source',
					external: [`${owner}/${id}`],
				}),
		),
		starts: new Map([[evalCase.after ?? evalCase, { digest: start, external: ['world'] }]]),
	};
	return await caseDefinition(inputs, evalCase);
}

function blocking(check: NamedGrader) {
	return { ...check, grader: { ...check.grader, blockOnFailure: true } } satisfies NamedGrader;
}

function serverOf(id: string) {
	return {
		server: { id, schema: {}, stateful: false, tools: [], database: new ServerDatabase({}) },
		digest: 'common',
		full: 'full',
		external: [`${id}/shared`],
		handlers: new Map<string, string>(),
	} satisfies DigestedServer;
}
