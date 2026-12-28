import type { AdapterSettings } from '@ascendo/core';
import type { Condition, Role } from '@ascendo/reporter';
import { describe, expect, test } from 'vitest';

import { ServerDatabase } from '#database/index.ts';
import type { DigestedServer } from '#servers/index.ts';

import { caseOf } from './discover/cases/case.fixture.ts';
import { keyAfter, keyRoot } from './keys.ts';
import { settingsOf, type HarnessSettings } from './settings.ts';

const DOCS = serverOf('docs');
const TRACKER = serverOf('tracker');

const RUN = { harness: 'stub', runtime: 'stub', settings: {} };

describe('chain keys', () => {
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
		expect.assertions(3);

		const key = keyOf([]);
		expect(keyOf([], { start: 'edited' })).not.toBe(key);

		const plugin = keyOf([], { condition: 'plugin', surface: '1' });
		expect(plugin).not.toBe(key);
		expect(keyOf([], { condition: 'plugin', surface: '2' })).not.toBe(plugin);
	});

	test('two Cases after the same message share it and nothing after it', () => {
		expect.assertions(2);

		const [ask, first] = keysOf({ id: 'refund/yes' });
		const [sameAsk, second] = keysOf({ id: 'refund/again' });
		expect(sameAsk).toBe(ask);
		expect(second).not.toBe(first);
	});

	test('a Case with another Role keeps the messages before it', () => {
		expect.assertions(2);

		const [ask, yes] = keysOf({});
		const [sameAsk, canary] = keysOf({ role: 'canary' });
		expect(sameAsk).toBe(ask);
		expect(canary).not.toBe(yes);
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
	const plugin = { digests: { surface, scope: 'scope', full: 'full', opaque: false } };
	const plugins = condition === 'plugin' ? [plugin] : [];
	return keyRoot(
		{ condition, plugins, world, start },
		evalCase,
		settingsOf(run, evalCase.overrides),
	);
}

interface Messages {
	readonly id?: string;
	readonly first?: string;
	readonly second?: string;
	readonly role?: Role;
}

function keysOf({
	id = 'refund/yes',
	first = 'Refund order 12.',
	second = 'Yes.',
	role = 'target',
}: Messages) {
	const ask = caseOf({ id: 'refund/ask', prompt: first });
	const inputs = { condition: 'baseline', plugins: [], world: [], start: 'start' } as const;
	const key = keyRoot(inputs, ask, RUN);
	return [key, keyAfter(key, { id, role, prompt: second }, RUN)] as const;
}

function serverOf(id: string) {
	return {
		id,
		schema: new Map<string, unknown>(),
		tools: [],
		listing: [],
		database: new ServerDatabase(),
		digest: 'digest',
		full: 'full',
		external: [],
		handlers: new Map<string, string>(),
	} satisfies DigestedServer;
}
