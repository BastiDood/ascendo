import type { AdapterSettings } from '@ascendo/core';
import type { Condition } from '@ascendo/reporter';
import { describe, expect, test } from 'vitest';

import { ServerDatabase } from '#database/index.ts';
import type { DigestedServer } from '#servers/index.ts';

import { caseOf } from './discover/cases/case.fixture.ts';
import { keyMessages } from './keys.ts';
import { AgentSettings, type HarnessSettings } from './settings.ts';

const DOCS = serverOf('docs');
const TRACKER = serverOf('tracker');

const RUN = { harness: 'stub', runtime: 'stub', settings: {} };

describe(keyMessages, () => {
	test('an edited message changes its own key and those of the messages after it', () => {
		expect.assertions(4);

		const [ask, yes] = keysOf({ first: 'Refund order 12.', second: 'Yes.' });
		const [sameAsk, otherYes] = keysOf({ first: 'Refund order 12.', second: 'No.' });
		const [otherAsk, laterYes] = keysOf({ first: 'Refund order 13.', second: 'Yes.' });
		expect(sameAsk).toBe(ask);
		expect(otherYes).not.toBe(yes);
		expect(otherAsk).not.toBe(ask);
		expect(laterYes).not.toBe(yes);
	});

	test('separates the Conditions, the start, and the Surface of each loaded Plugin', () => {
		expect.assertions(4);

		const key = keyOf([]);
		expect(keyOf([], { start: 'edited' })).not.toBe(key);

		const plugin = keyOf([], { condition: 'plugin', surface: '1' });
		expect(plugin).not.toBe(key);
		expect(keyOf([], { condition: 'plugin', surface: '2' })).not.toBe(plugin);
		// The Baseline Condition loads no Plugin.
		expect(keyOf([], { surface: '2' })).toBe(key);
	});

	test('two Cases after the same message share no Session', () => {
		expect.assertions(1);

		const [first] = keysOf({ id: 'refund/yes' });
		const [second] = keysOf({ id: 'refund/again' });
		expect(first).not.toBe(second);
	});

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

interface KeyInputs {
	readonly run?: HarnessSettings;
	readonly section?: AdapterSettings;
	readonly condition?: Condition;
	readonly start?: string;
	/** The Surface digest of the Plugin that the Case loads. */
	readonly surface?: string;
}

function keyOf(
	set: readonly DigestedServer[],
	{
		run = RUN,
		section = {},
		condition = 'baseline',
		start = 'start',
		surface = '1',
	}: KeyInputs = {},
) {
	const world = set.map(server => ({ server, inserts: [], tools: [] }));
	const evalCase = caseOf({ overrides: new Map([['stub', section]]), plugins: ['docs'], world });
	const [{ key }] = keyMessages(
		{
			agentSettings: new AgentSettings(run),
			plugins: new Map([
				['docs', { digests: { surface, scope: 'scope', full: 'full', opaque: false } }],
			]),
			starts: new Map([[evalCase, { digest: start, external: [] }]]),
		},
		{ case: evalCase, condition, messages: [evalCase] },
	);
	return key;
}

interface Messages {
	readonly id?: string;
	readonly first?: string;
	readonly second?: string;
}

function keysOf({ id = 'refund/yes', first = 'Refund order 12.', second = 'Yes.' }: Messages) {
	const ask = caseOf({ id: 'refund/ask', prompt: first });
	const evalCase = caseOf({ id, prompt: second, after: ask });
	return keyMessages(
		{
			agentSettings: new AgentSettings(RUN),
			plugins: new Map<string, never>(),
			starts: new Map([[ask, { digest: 'start', external: [] }]]),
		},
		{ case: evalCase, condition: 'baseline', messages: [ask, evalCase] },
	).map(({ key }) => key);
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
