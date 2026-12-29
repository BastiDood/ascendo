import { describe, expect, test } from 'vitest';

import { attemptLine } from './roles.ts';

describe(attemptLine, () => {
	test.for([
		[
			'lite',
			3,
			'INCONCLUSIVE',
			3,
			'3 Attempts per Case \u00B7 Use `asc run full` or add Root Cases.',
		],
		[
			'full',
			7,
			'INCONCLUSIVE',
			7,
			'7 Attempts per Case \u00B7 Run Limit Reached. Add Root Cases or raise `maxRuns`.',
		],
		['full', 7, 'INCONCLUSIVE', 2, '2 Attempts per Case \u00B7 Stopped before a Verdict.'],
		['lite', 3, 'IMPROVED', 1, '1 Attempt per Case'],
	] as const)(
		'%s with %i allowed Attempts and %s after %i',
		([mode, attemptLimit, verdict, attempts, line]) => {
			expect.assertions(1);
			const report = { mode, attemptLimit, settings: { maxRuns: 7 } };
			expect(attemptLine(report, { test: 'superiority', verdict, attempts })).toBe(line);
		},
	);

	test('a perfect Plugin cannot settle the Role at the limit of both Modes', () => {
		expect.assertions(1);
		const line = attemptLine(
			{ mode: 'lite', attemptLimit: 3, settings: { maxRuns: 3 } },
			{ test: 'superiority', verdict: 'INCONCLUSIVE', attempts: 3, insufficientCases: true },
		);
		expect(line).toBe(
			'3 Attempts per Case \u00B7 Needs More Cases. Even a perfect Plugin falls short at this limit. Add Root Cases or raise `maxRuns`.',
		);
	});
});
