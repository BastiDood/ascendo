import { describe, expect, test } from 'vitest';

import { ServerDatabase } from './database.ts';
import type { ObservedCopy } from './invocation.ts';
import { chainKey } from './launch.ts';
import type { Server } from './servers/index.ts';

const docs = serverOf('docs');
const tracker = serverOf('tracker');

const SETTINGS = {
	concurrency: 1,
	votes: 5,
	run: { harness: 'stub', settings: {} },
	judge: { harness: 'stub', settings: {} },
};

describe(chainKey, () => {
	test('covers the set of servers and the digests of its servers only', () => {
		expect.assertions(3);

		const key = keyOf([docs], { docs: '1', tracker: '1' });

		expect(keyOf([docs], { docs: '1', tracker: '2' })).toBe(key);
		expect(keyOf([docs], { docs: '2', tracker: '1' })).not.toBe(key);
		expect(keyOf([docs, tracker], { docs: '1', tracker: '1' })).not.toBe(key);
	});
});

function keyOf(
	set: readonly Server[],
	{
		docs: docsDigest,
		tracker: trackerDigest,
	}: { readonly docs: string; readonly tracker: string },
) {
	const servers = new Map([
		[
			'docs',
			{ server: docs, digest: docsDigest, full: 'full', handlers: new Map<string, string>() },
		],
		[
			'tracker',
			{
				server: tracker,
				digest: trackerDigest,
				full: 'full',
				handlers: new Map<string, string>(),
			},
		],
	]);
	return chainKey(
		{ settings: SETTINGS, servers, plugins: new Map<string, ObservedCopy>() },
		'baseline',
		{
			digest: 'start',
			world: set.map(server => ({ server, inserts: [], tools: [] })),
			plugins: [],
		},
		{ case: 'a' },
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
