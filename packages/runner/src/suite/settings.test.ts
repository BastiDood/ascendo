import type { Harness } from '@ascendo/core/harness';
import type { Except } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { resolveSettings } from './settings.ts';

describe('settings resolution', () => {
	test('keeps agent tools in the chain and out of the judge settings of a pin', () => {
		expect.assertions(3);

		const harness = {
			...HAIKU,
			settings: { model: 'haiku', tools: ['WebSearch'] },
			voting: {
				defaults: OPUS.settings,
				settings: HAIKU.settings,
				overrides: HAIKU.overrides,
			},
		};
		const { run, judge } = resolveSettings(harness, { concurrency: 1, votes: 5, maxRuns: 5 });
		expect(run.settings).toStrictEqual({ model: 'haiku', tools: ['WebSearch'] });
		expect(judge.settings).toStrictEqual({ model: 'opus' });

		const { judge: explicit } = resolveSettings(
			{ ...STUB, settings: {}, judge: harness },
			{ concurrency: 1, votes: 5, maxRuns: 5 },
		);
		expect(explicit.settings).toStrictEqual({ model: 'haiku' });
	});

	test('lets a harness without a judge judge its own runs', () => {
		expect.assertions(1);

		const settings = resolveSettings(HAIKU, { concurrency: 1, votes: 5, maxRuns: 5 });

		expect(settings).toStrictEqual({
			concurrency: 1,
			votes: 5,
			maxRuns: 5,
			run: { harness: 'stub', runtime: 'stub', settings: { model: 'haiku' } },
			judge: { harness: 'stub', runtime: 'stub', settings: { model: 'haiku' } },
		});
	});

	test('gives the judge the settings of its own harness', () => {
		expect.assertions(1);

		const { judge } = resolveSettings(
			{ ...HAIKU, judge: OPUS },
			{ concurrency: 1, votes: 5, maxRuns: 5 },
		);
		expect(judge).toStrictEqual({
			harness: 'stub',
			runtime: 'stub',
			settings: { model: 'opus' },
		});
	});
});

const STUB = {
	id: 'stub',
	runtime: 'stub',
	overrides: { '~standard': { version: 1, vendor: 'stub', validate: () => ({ value: {} }) } },
	version: async () => await Promise.resolve('1.0.0'),
	scope: () => ({ excerpts: [], startup: { commands: [], programs: [] }, roots: [] }),
	start() {
		throw new TypeError('No session starts in this test.');
	},
} satisfies Except<Harness, 'settings'>;

const HAIKU = { ...STUB, settings: { model: 'haiku' } } satisfies Harness;

const OPUS = { ...STUB, settings: { model: 'opus' } } satisfies Harness;
