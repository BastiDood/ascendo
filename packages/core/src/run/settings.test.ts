import { describe, expect, test } from 'vitest';

import { resolveSettings } from './settings.ts';

describe('settings resolution', () => {
	test('falls back to the run settings for the mock and the judge', () => {
		expect.assertions(1);

		const settings = resolveSettings({
			models: { run: { model: 'haiku', effort: 'low' }, judge: { model: 'opus' } },
			runs: 3,
			ablation: false,
			concurrency: 1,
		});

		expect(settings).toStrictEqual({
			runs: 3,
			ablation: false,
			concurrency: 1,
			run: { model: 'haiku', effort: 'low' },
			mock: { model: 'haiku', effort: 'low' },
			judge: { model: 'opus', effort: 'low' },
		});
	});
});
