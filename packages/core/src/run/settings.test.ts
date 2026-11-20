import { describe, expect, test } from 'vitest';

import { resolveJudge, resolveSettings } from './settings.ts';

describe('settings resolution', () => {
	test('falls back to the run settings and the defaults of core', () => {
		expect.assertions(1);

		const settings = resolveSettings({
			models: { run: { model: 'haiku', effort: 'low' }, judge: { model: 'opus' } },
		});

		expect(settings).toStrictEqual({
			runs: 3,
			ablation: false,
			threshold: 1,
			run: { model: 'haiku', effort: 'low' },
			mock: { model: 'haiku', effort: 'low' },
			judge: { model: 'opus', effort: 'low' },
		});
	});
});

describe('judge settings resolution', () => {
	test('lets the front matter of a judge override the judge settings', () => {
		expect.assertions(1);

		const judge = resolveJudge(
			{ model: 'opus', effort: 'low' },
			{ effort: 'high', votes: 3, weight: 2 },
		);

		expect(judge).toStrictEqual({ settings: { model: 'opus', effort: 'high' }, votes: 3 });
	});
});
