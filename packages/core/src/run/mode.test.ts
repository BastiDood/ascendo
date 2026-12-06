import { describe, expect, test } from 'vitest';

import { maxRunsOf } from './mode.ts';
import { FIRST_WAVE } from './score/index.ts';

describe(maxRunsOf, () => {
	test('lite caps the waves at the first wave, and full keeps the configured maximum', () => {
		expect.assertions(2);

		expect(maxRunsOf('lite', 10)).toBe(FIRST_WAVE);
		expect(maxRunsOf('full', 10)).toBe(10);
	});
});
