import { assert, expect, test } from 'vitest';

import type { ReadRun } from '#score/index.ts';

import { schedule } from './index.ts';

const CASE = {
	id: 'refund',
	root: 'refund',
	role: 'canary',
	needsBaseline: false,
} as const;

test.for([
	[{ status: 'completed', score: 1 }, 4],
	[{ status: 'errored' }, 1],
	[{ status: 'interrupted' }, 1],
] as const)('after a Run with %o, %i Attempts run', async ([outcome, attempts]) => {
	expect.assertions(1);
	const runs: ReadRun[] = [];
	const finished = await schedule({
		cases: [CASE],
		limit: 4,
		async bring({ plugin }) {
			const [attempt] = plugin.values();
			assert(typeof attempt !== 'undefined');
			runs.push({ case: CASE.id, condition: 'plugin', attempt, ...outcome });
			return await Promise.resolve(runs);
		},
	});
	expect(finished).toHaveLength(attempts);
});
