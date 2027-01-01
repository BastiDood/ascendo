import { expect, test } from 'vitest';

import { caseIssues } from './enforcement.ts';

test('a missing reference stays visible beside a current Plugin gap without duplicating the missing Run', () => {
	expect.assertions(1);
	const comparison = {
		grader: 'order.md',
		source: 'Suite',
		policy: 'minPassRateChange',
		limit: { passes: 1, per: 4 },
		decision: 'unresolved',
	} as const;
	const entry = {
		id: 'constructor',
		plugin: { summary: { runs: 0 } },
		enforcement: {
			passed: [],
			failed: [],
			unresolved: [],
			cleared: [],
			blocked: [],
			comparisons: [
				{ ...comparison, reason: 'uncertain-reference' },
				{ ...comparison, grader: 'proof.ts', reason: 'uncertain-plugin' },
			],
		},
	} as const;
	expect(caseIssues(entry, []).toArray()).toMatchObject([
		{ severity: 'reference', grader: 'order.md' },
		{ severity: 'plugin', grader: 'proof.ts' },
	]);
});
