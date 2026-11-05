import { describe, expect, test } from 'vitest';

import { resolveSettings } from './settings.ts';

describe('settings resolution', () => {
	test('falls back to the run settings and the defaults of core', () => {
		expect.assertions(1);

		const settings = resolveSettings({
			models: { run: { model: 'haiku', effort: 'low' }, judge: { model: 'opus' } },
		});

		expect(settings).toStrictEqual({
			runs: 3,
			threshold: 1,
			run: { model: 'haiku', effort: 'low' },
			mock: { model: 'haiku', effort: 'low' },
			judge: { model: 'opus', effort: 'low' },
		});
	});
});
