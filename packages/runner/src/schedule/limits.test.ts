import { expect, test } from 'vitest';

import { LITE_RUNS, maxRunsOf } from './limits.ts';

test.for([
	['lite', 10, LITE_RUNS],
	['lite', 1, 1],
	['full', 10, 10],
] as const)('`%s` with `maxRuns: %i` stops at %i Attempts', ([mode, configured, limit]) => {
	expect.assertions(1);
	expect(maxRunsOf(mode, configured)).toBe(limit);
});
