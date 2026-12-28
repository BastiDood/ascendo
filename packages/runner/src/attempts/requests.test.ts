import { expect, test } from 'vitest';

import { requestsFor } from './requests.ts';

test('asks one Attempt to serve every selected Case of a Role', () => {
	expect.assertions(1);
	const messages = [
		{ case: { id: 'ask', role: 'canary' }, isSelected: true },
		{ case: { id: 'yes', role: 'target' }, isSelected: true },
		{ case: { id: 'other', role: 'target' }, isSelected: false },
		{ case: { id: 'no', role: 'target' }, isSelected: true },
	] as const;
	expect(requestsFor(messages, new Map([['no', 2]]))).toStrictEqual([
		{ cases: [1, 3], attempts: 2, runs: new Map([[3, 2]]) },
	]);
});
