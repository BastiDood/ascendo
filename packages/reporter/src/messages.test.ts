import { describe, expect, test } from 'vitest';

import { isReused, messageResult, sessionTotal, unavailableChecks } from './messages.ts';
import type { AnsweredMessage, FinishedRun } from './schema.ts';

const GRADE = {
	kind: 'assertion',
	id: 'asks.ts',
	rationale: '',
	weight: 1,
	zeroOnFailure: false,
	reused: false,
} as const;
const PASS = { ...GRADE, value: true } as const;
const FAIL = { ...GRADE, value: false } as const;
const UNAVAILABLE = { ...GRADE, value: null } as const;

describe(messageResult, () => {
	test.for([
		{ index: 0, completed: 'answered', blocked: 'answered', errored: 'answered' },
		{ index: 1, completed: 'passed', blocked: 'failed', errored: 'errored' },
		{ index: 2, completed: 'answered', blocked: 'unsent', errored: 'unsent' },
	] as const)('at the message $index', ({ index, ...marks }) => {
		expect.assertions(3);

		const open = answerTo('open');
		const completed = run('completed', [
			open,
			answerTo('ask', [PASS]),
			answerTo('confirm'),
			answerTo('yes'),
		]);
		expect(messageResult(completed, index)).toMatchObject({ mark: marks.completed });

		const blocked = run('blocked', [open, answerTo('ask', [FAIL])]);
		expect(messageResult(blocked, index)).toMatchObject({ mark: marks.blocked });

		const errored = run('errored', [open, answerTo('ask')]);
		expect(messageResult(errored, index)).toMatchObject({ mark: marks.errored });
	});
});

test('an interrupted Attempt does not claim that a message was never sent', () => {
	expect.assertions(1);
	expect(
		messageResult(
			{
				case: 'yes',
				condition: 'plugin',
				attempt: 1,
				status: 'interrupted',
				reason: 'stopped',
			},
			0,
		),
	).toStrictEqual({ mark: 'interrupted', checks: [] });
});

test('one new Session makes the whole Attempt new', () => {
	expect.assertions(2);
	const stored = { ...answerTo('ask'), reused: true };
	expect(isReused({ messages: [stored, answerTo('yes')] })).toBe(false);
	expect(isReused({ messages: [stored, stored] })).toBe(true);
});

test('a Session without a price leaves the cost of the Attempt unknown', () => {
	expect.assertions(2);
	const priced = { ...answerTo('ask'), session: { errors: [], costUsd: 2 } };
	expect(sessionTotal({ messages: [priced, priced] }, 'costUsd')).toBe(4);
	expect(sessionTotal({ messages: [priced, answerTo('yes')] }, 'costUsd')).toBeUndefined();
});

test('a blocked Run lacks no Evidence', () => {
	expect.assertions(2);
	const graders = [UNAVAILABLE, PASS];
	const messages = [answerTo('yes')] as const;
	const blocked = run('blocked', messages);
	expect(unavailableChecks({ ...blocked, status: 'completed', graders })).toStrictEqual([
		UNAVAILABLE,
	]);
	expect(unavailableChecks(blocked)).toStrictEqual([]);
});

function answerTo(owner: string, checks: AnsweredMessage['checks'] = []) {
	return {
		case: owner,
		id: owner,
		checks,
		triggers: [],
		reused: false,
		session: { errors: [] },
		judgeSessions: [],
		pessimized: [],
		disclosed: [],
		directory: '',
	} satisfies AnsweredMessage;
}

// oxlint-disable-next-line slopstopper/prefer-class-over-factory -- a fixture of a plain contract
function run(status: FinishedRun['status'], messages: FinishedRun['messages']) {
	return {
		case: 'yes',
		condition: 'plugin',
		attempt: 1,
		status,
		messages,
		score: 0,
		graders: [],
		versions: { run: [], judge: [] },
		stale: false,
		observed: {},
	} satisfies FinishedRun;
}
