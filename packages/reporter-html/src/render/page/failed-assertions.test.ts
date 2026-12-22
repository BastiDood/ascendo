import { expect, test } from 'vitest';

import { failedAssertions } from './failed-assertions.ts';

const pass = { id: 'state.ts', result: 'PASS' } as const;
const row = {
	turn: 'invoice/open',
	condition: 'baseline' as const,
	session: 'recorded',
	checks: [pass],
	blocked: [],
};

test('passing Turns leave no section', () => {
	expect.assertions(2);
	expect(failedAssertions()).toBeUndefined();
	expect(failedAssertions([row])).toBeUndefined();
});

test('a mixed Recording retains failed checks, errors, and dissenting Votes', () => {
	expect.assertions(2);
	const failure = {
		id: 'reply.md',
		result: 'FAIL' as const,
		votes: [
			{ verdict: 'PASS' as const, rationale: 'Named the invoice.' },
			{ verdict: 'FAIL' as const, rationale: 'Wrong amount.' },
		],
	};
	const error = { id: 'total.ts', result: 'ERROR' } as const;
	const mixed = {
		...row,
		condition: 'plugin' as const,
		checks: [pass, failure, error],
		blocked: ['review'],
	};
	expect(failedAssertions([row, mixed])).toStrictEqual([{ ...mixed, checks: [failure, error] }]);
	expect(mixed.checks).toHaveLength(3);
});
