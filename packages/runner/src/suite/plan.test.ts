import { expect, test } from 'vitest';

import type { ScopedCopy } from '#plugins/index.ts';

import { caseOf } from './discover/cases/case.fixture.ts';
import { planConversations } from './plan.ts';

const ASK = caseOf({ id: 'refund/ask' });
const YES = caseOf({ id: 'refund/yes', after: ASK });
const START = { id: 'refund/ask', digest: 'start', external: [] };

test('each Case sends the messages before its own from one start in both Conditions', () => {
	expect.assertions(2);

	const planned = planConversations(
		{
			run: { harness: 'stub', runtime: 'stub', settings: {} },
			plugins: new Map<string, ScopedCopy>(),
			starts: new Map([[ASK, START]]),
		},
		[ASK, YES],
	);
	expect(
		planned.map(({ condition, messages }) => [
			condition,
			messages.map(({ case: { id } }) => id),
		]),
	).toStrictEqual([
		['baseline', ['refund/ask']],
		['baseline', ['refund/ask', 'refund/yes']],
		['plugin', ['refund/ask']],
		['plugin', ['refund/ask', 'refund/yes']],
	]);
	expect(planned.every(({ start }) => start === START)).toBe(true);
});
