import { expect, test } from 'vitest';

import { limitsOf } from './limits.ts';

test.for([
	['lite', 10, 1, 3],
	['full', 10, 3, 10],
	['full', 3, 3, 3],
] as const)(
	'`%s` with `maxRuns: %i` allows %i to %i Attempts',
	([mode, configured, minRuns, maxRuns]) => {
		expect.assertions(1);
		expect(limitsOf(mode, configured)).toStrictEqual({ minRuns, maxRuns });
	},
);
