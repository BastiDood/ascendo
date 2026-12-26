import type { AdapterSettings } from '@ascendo/core';
import { describe, expect, test } from 'vitest';

import { chainKey } from './chain.ts';
import { ServerDatabase } from './database.ts';
import type { ObservedCopy } from './invocation.ts';
import type { DigestedServer } from './servers/index.ts';
import { AgentSettings, type HarnessSettings } from './settings.ts';

const DOCS = serverOf('docs');
const TRACKER = serverOf('tracker');

const RUN = { harness: 'stub', runtime: 'stub', settings: {} };

describe(chainKey, () => {
	test('keys a Run by Runtime and final settings under the same Harness ID', () => {
		expect.assertions(3);

		const low = { ...RUN, settings: { effort: 'low' } };
		const high = { ...RUN, settings: { effort: 'high' } };
		const key = keyOf([], { run: high });
		expect(keyOf([], { run: low, section: { effort: 'high' } })).toBe(key);
		expect(keyOf([], { run: low })).not.toBe(key);
		expect(keyOf([], { run: { ...high, runtime: 'other' } })).not.toBe(key);
	});

	test('covers the set of servers by the common digest of each one', () => {
		expect.assertions(3);

		const key = keyOf([DOCS]);
		expect(keyOf([{ ...DOCS, full: 'edited' }])).toBe(key);
		expect(keyOf([{ ...DOCS, digest: 'edited' }])).not.toBe(key);
		expect(keyOf([DOCS, TRACKER])).not.toBe(key);
	});
});

function keyOf(
	set: readonly DigestedServer[],
	{ run = RUN, section = {} }: { run?: HarnessSettings; section?: AdapterSettings } = {},
) {
	return chainKey(
		{
			agentSettings: new AgentSettings(run),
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
		tools: [],
		listing: [],
		database: new ServerDatabase(),
		digest: 'digest',
		full: 'full',
		external: [],
		handlers: new Map<string, string>(),
	} satisfies DigestedServer;
}
