import type { Except } from 'type-fest';
import { describe, expect, test } from 'vitest';

import type { Harness } from '#adapter/harness.ts';

import { resolveSettings } from './settings.ts';

describe('settings resolution', () => {
	test('lets a harness without a judge judge its own runs', () => {
		expect.assertions(1);

		const settings = resolveSettings(HAIKU, { concurrency: 1, votes: 5 });

		expect(settings).toStrictEqual({
			concurrency: 1,
			votes: 5,
			run: { harness: 'stub', settings: { model: 'haiku' } },
			judge: { harness: 'stub', settings: { model: 'haiku' } },
		});
	});

	test('gives the judge the settings of its own harness', () => {
		expect.assertions(1);

		const { judge } = resolveSettings({ ...HAIKU, judge: OPUS }, { concurrency: 1, votes: 5 });

		expect(judge).toStrictEqual({ harness: 'stub', settings: { model: 'opus' } });
	});
});

const STUB = {
	id: 'stub',
	runtime: 'stub',
	overrides: { '~standard': { version: 1, vendor: 'stub', validate: () => ({ value: {} }) } },
	version: async () => await Promise.resolve('1.0.0'),
	scope: () => ({ excerpts: [], executes: false, roots: [] }),
	start() {
		throw new TypeError('No session starts in this test.');
	},
} satisfies Except<Harness, 'settings'>;

const HAIKU = { ...STUB, settings: { model: 'haiku' } } satisfies Harness;

const OPUS = { ...STUB, settings: { model: 'opus' } } satisfies Harness;
