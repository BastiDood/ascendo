import { describe, expect, test } from 'vitest';

import { ServerDatabase } from '#run/database.ts';
import type { Case, Judge } from '#run/discover/index.ts';
import { Memo } from '#run/memo.ts';
import type { Server } from '#run/servers/index.ts';

import { caseDefinition } from './definition.ts';

const docs = serverOf('docs');
const tracker = serverOf('tracker');

const SETTINGS = {
	concurrency: 1,
	votes: 5,
	run: { harness: 'stub', settings: {} },
	judge: { harness: 'stub', settings: {} },
};

describe(caseDefinition, () => {
	test('distinguishes each failure setting on each Grader with unchanged source files', async () => {
		expect.assertions(1);
		const digests = { docs: '1', tracker: '1' };
		const disabled = { zeroOnFailure: false, propagateOnFailure: false };
		const zero = { ...disabled, zeroOnFailure: true };
		const propagate = { ...disabled, propagateOnFailure: true };
		const policies = [
			[disabled, disabled],
			[zero, disabled],
			[propagate, disabled],
			[disabled, zero],
			[disabled, propagate],
		] as const;
		const definitions = await Promise.all(
			policies.map(
				async ([code, judge]) =>
					await definitionOf([docs], digests, {
						graders: [
							{
								id: 'answer.ts',
								grader: {
									...code,
									weight: 1,
									cache: true,
									check: async () => await Promise.resolve({ score: 1 }),
								},
							},
						],
						judges: [
							{
								id: 'answer.md',
								frontMatter: { ...judge, votes: 1, weight: 1 },
								overrides: new Map([['stub', {}]]),
								rubric: 'Does the answer cite the docs?',
							},
						],
					}),
			),
		);
		const { size } = new Set(definitions);
		expect(size).toBe(policies.length);
	});

	test('covers the effective Votes of each Judge independently of the Suite default', async () => {
		expect.assertions(2);
		const digests = { docs: '1', tracker: '1' };
		const judge = {
			id: 'answer.md',
			frontMatter: { zeroOnFailure: false, propagateOnFailure: false, votes: 1, weight: 1 },
			overrides: new Map([['stub', {}]]),
			rubric: 'Does the answer cite the docs?',
		} satisfies Judge;
		const other = { ...judge, frontMatter: { ...judge.frontMatter, votes: 5 } };
		const [original, same, changed] = await Promise.all([
			definitionOf([docs], digests, { judges: [judge], votes: 1 }),
			definitionOf([docs], digests, { judges: [judge], votes: 5 }),
			definitionOf([docs], digests, { judges: [other], votes: 5 }),
		]);
		expect(same).toBe(original);
		expect(changed).not.toBe(original);
	});

	test('changes with the set of servers and the servers in it only', async () => {
		expect.assertions(3);

		const [key, outside, inside, wider] = await Promise.all([
			definitionOf([docs], { docs: '1', tracker: '1' }),
			definitionOf([docs], { docs: '1', tracker: '2' }),
			definitionOf([docs], { docs: '2', tracker: '1' }),
			definitionOf([docs, tracker], { docs: '1', tracker: '1' }),
		]);

		expect(outside).toBe(key);
		expect(inside).not.toBe(key);
		expect(wider).not.toBe(key);
	});
});

async function definitionOf(
	set: readonly Server[],
	{
		docs: docsDigest,
		tracker: trackerDigest,
	}: { readonly docs: string; readonly tracker: string },
	{
		graders = [],
		judges = [],
		votes = SETTINGS.votes,
	}: {
		readonly graders?: Case['graders'];
		readonly judges?: readonly Judge[];
		readonly votes?: number;
	} = {},
) {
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
	return await caseDefinition(
		{
			settings: { ...SETTINGS, votes },
			servers: new Map([
				[
					'docs',
					{
						server: docs,
						digest: 'catalog',
						full: docsDigest,
						handlers: new Map<string, string>(),
					},
				],
				[
					'tracker',
					{
						server: tracker,
						digest: 'catalog',
						full: trackerDigest,
						handlers: new Map<string, string>(),
					},
				],
			]),
			graderDigests: new Memo(async () => await Promise.resolve('graders')),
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
