import type { AdapterSettings } from '@ascendo/core';
import { describe, expect, test } from 'vitest';

import { chainKey } from './chain.ts';
import { ServerDatabase } from './database.ts';
import type { ObservedCopy } from './invocation.ts';
import type { Server } from './servers/index.ts';
import { AgentSettings, type HarnessSettings } from './settings.ts';

const DOCS = serverOf('docs');
const TRACKER = serverOf('tracker');

const RUN = { harness: 'stub', runtime: 'stub', settings: {} };

describe(chainKey, () => {
	test('keys a Run by Runtime and final settings under the same Harness ID', () => {
		expect.assertions(3);

		const servers = { docs: '1', tracker: '1' };
		const low = { ...RUN, settings: { effort: 'low' } };
		const high = { ...RUN, settings: { effort: 'high' } };
		const key = keyOf([], servers, { run: high });
		expect(keyOf([], servers, { run: low, section: { effort: 'high' } })).toBe(key);
		expect(keyOf([], servers, { run: low })).not.toBe(key);
		expect(keyOf([], servers, { run: { ...high, runtime: 'other' } })).not.toBe(key);
	});

	test('covers the set of servers and the digests of its servers only', () => {
		expect.assertions(3);

		const key = keyOf([DOCS], { docs: '1', tracker: '1' });
		expect(keyOf([DOCS], { docs: '1', tracker: '2' })).toBe(key);
		expect(keyOf([DOCS], { docs: '2', tracker: '1' })).not.toBe(key);
		expect(keyOf([DOCS, TRACKER], { docs: '1', tracker: '1' })).not.toBe(key);
	});
});

function keyOf(
	set: readonly Server[],
	{
		docs: docsDigest,
		tracker: trackerDigest,
	}: { readonly docs: string; readonly tracker: string },
	{ run = RUN, section = {} }: { run?: HarnessSettings; section?: AdapterSettings } = {},
) {
	const servers = new Map([
		[
			'docs',
			{ server: DOCS, digest: docsDigest, full: 'full', handlers: new Map<string, string>() },
		],
		[
			'tracker',
			{
				server: TRACKER,
				digest: trackerDigest,
				full: 'full',
				handlers: new Map<string, string>(),
			},
		],
	]);
	return chainKey(
		{
			agentSettings: new AgentSettings(run),
			servers,
			plugins: new Map<string, ObservedCopy>(),
		},
		'baseline',
		{
			digest: 'start',
			world: set.map(server => ({ server, inserts: [], tools: [] })),
			plugins: [],
			overrides: new Map([['stub', section]]),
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
