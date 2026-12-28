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
			'7 Attempts per Case \u00B7 Add Root Cases or raise `maxRuns`.',
		],
		['full', 7, 'INCONCLUSIVE', 2, '2 Attempts per Case \u00B7 Stopped before a Verdict.'],
		['full', 7, 'IMPROVED', 1, '1 Attempt per Case'],
		// A `full` run stops there too.
		[
			'lite',
			7,
			'INCONCLUSIVE',
			7,
			'7 Attempts per Case \u00B7 Add Root Cases or raise `maxRuns`.',
		],
	] as const)(
		'%s with %i allowed Attempts and %s after %i',
		([mode, attemptLimit, verdict, attempts, line]) => {
			expect.assertions(1);
			const report = { mode, attemptLimit, settings: { maxRuns: 7 } };
			expect(attemptLine(report, { test: 'superiority', verdict, attempts })).toBe(line);
		},
	);
});
