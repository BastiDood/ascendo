import { expect, test } from 'vitest';

import { judgedCases, type ReadRun } from './readings.ts';

const RUN = { case: 'refund', condition: 'plugin' } as const;
const CASE = { id: 'refund', root: 'refund' };

test('orders the Runs by Attempt and ends before the first one without a result', () => {
	expect.assertions(2);
	const runs: ReadRun[] = [
		{ ...RUN, attempt: 4, status: 'completed', score: 1 },
		{ ...RUN, attempt: 2, status: 'blocked' },
		{ ...RUN, attempt: 3, status: 'errored' },
		{ ...RUN, attempt: 1, status: 'completed', score: 0.5 },
	];
	const canary = { ...CASE, role: 'canary' } as const;
	expect(judgedCases([canary], runs)).toStrictEqual([
		{ ...canary, interrupted: true, subject: [0.5, null], reference: [] },
	]);
	const target = { ...CASE, role: 'target' } as const;
	expect(judgedCases([target], runs)).toStrictEqual([
		{ ...target, interrupted: true, subject: [0.5, 0], reference: [] },
	]);
});
