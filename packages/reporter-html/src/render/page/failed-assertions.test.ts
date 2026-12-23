import { expect, test } from 'vitest';

import { failedAssertions } from './failed-assertions.ts';

const PASS = { id: 'state.ts', result: 'PASS' } as const;
const ROW = {
	turn: 'invoice/open',
	condition: 'baseline' as const,
	session: 'recorded',
	checks: [PASS],
	blocked: [],
};

test('passing Turns leave no section', () => {
	expect.assertions(2);
	expect(failedAssertions()).toBeUndefined();
	expect(failedAssertions([ROW])).toBeUndefined();
});

test('a mixed Recording retains failed, errored, and unavailable checks with their Evidence', () => {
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
	const unavailable = {
		id: 'notify.ts',
		result: 'UNAVAILABLE',
		rationale: 'The notification result was unavailable.',
	} as const;
	const mixed = {
		...ROW,
		condition: 'plugin' as const,
		checks: [PASS, failure, error, unavailable],
		blocked: ['review'],
	};
	expect(failedAssertions([ROW, mixed])).toStrictEqual([
		{ ...mixed, checks: [failure, error, unavailable] },
	]);
	expect(mixed.checks).toHaveLength(4);
});
