import { describe, expect, test } from 'vitest';

import { caseOf } from './discover/cases/case.fixture.ts';
import { messagePriority, planConversations } from './plan.ts';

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
	test('an earlier message ranks above every later one', () => {
		expect.assertions(1);

		const ranks = [0, 1, 2].map(message =>
			messagePriority({ messages: 3, message, judgeSteps: 2 }),
		);

		// The last message still waits for two dependent Votes.
		expect(ranks).toStrictEqual([5, 4, 3]);
	});
});
