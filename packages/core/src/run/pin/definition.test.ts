import { describe, expect, test } from 'vitest';

import { ServerDatabase } from '#run/database.ts';
import type { Case } from '#run/discover/index.ts';
import { Memo } from '#run/memo.ts';
import type { Server } from '#run/servers/index.ts';

import { caseDefinition } from './definition.ts';

const docs = serverOf('docs');
const tracker = serverOf('tracker');

const SETTINGS = {
	concurrency: 1,
	run: { harness: 'stub', settings: {} },
	judge: { harness: 'stub', settings: {} },
};

describe(caseDefinition, () => {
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
		graders: [],
		judges: [],
		plugins: [],
	} satisfies Case;
	return await caseDefinition(
		{
			settings: SETTINGS,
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
