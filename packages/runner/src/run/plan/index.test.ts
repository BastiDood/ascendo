import { describe, expect, test } from 'vitest';

import { caseOf } from '#run/discover/case.fixture.ts';

import { messagePriority, planConversations } from './index.ts';

const ASK = caseOf({ id: 'refund/ask' });
const YES = caseOf({ id: 'refund/yes', after: ASK });

describe(planConversations, () => {
	test('each Case sends the messages before its own in both Conditions', () => {
		expect.assertions(1);

		const planned = planConversations([ASK, YES]);
		expect(planned.map(({ condition, messages }) => [condition, messages])).toStrictEqual([
			['baseline', [ASK]],
			['baseline', [ASK, YES]],
			['plugin', [ASK]],
			['plugin', [ASK, YES]],
		]);
	});
});

describe(messagePriority, () => {
	test('the first of two sequential Attempts ranks above every later message', () => {
		expect.assertions(1);

		const ranks = [2, 1].flatMap(attempts =>
			[0, 1, 2].map(message =>
				messagePriority({ messages: 3, message, attempts, judgeSteps: 2 }),
			),
		);

		// The last message still waits for two dependent Votes.
		expect(ranks).toStrictEqual([8, 7, 6, 5, 4, 3]);
	});
});
