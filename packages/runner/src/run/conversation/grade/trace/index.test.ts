import type { AgentInfo, ReplyStep, Step, ToolStep } from '@ascendo/core';
import { assert, describe, expect, test } from 'vitest';

import { createTrace } from './index.ts';

const MAIN = { id: 'main', skills: [], horizons: [] } satisfies AgentInfo;

test('groups the same step objects by agent', () => {
	expect.assertions(5);

	const steps = [tool('main', 1, 2), tool('child', 3, 4), tool('main', 5, 6)] as const;
	const { agents, transcript } = traceOf(steps, [
		MAIN,
		{ ...MAIN, id: 'child' },
		{ ...MAIN, id: 'idle' },
	]);
	expect(transcript).toBe(steps);

	const [first, , last] = steps;
	const main = agents.get('main');
	assert(typeof main !== 'undefined');
	const [start, end, ...rest] = main.transcript;
	expect(start).toBe(first);
	expect(end).toBe(last);
	expect(rest).toStrictEqual([]);

	const idle = agents.get('idle');
	expect(idle?.transcript).toStrictEqual([]);
});

describe('before', () => {
	test.for([
		['a result before the next start', [1, 2], [3, 4], true],
		['two calls that overlap', [1, 3], [2, 4], false],
	] as const)('orders one agent by %s', ([, [start, end], [next, done], expected]) => {
		expect.assertions(2);

		const a = tool('main', start, end);
		const b = tool('main', next, done);
		const { before } = traceOf([a, b], [MAIN]);
		expect(before(a, b)).toBe(expected);
		expect(before(b, a)).toBe(false);
	});

	test('orders nothing behind a call without a final result', () => {
		expect.assertions(1);

		const a = tool('main', 1);
		const b = tool('main', 3, 4);
		const { before } = traceOf([a, b], [MAIN]);
		expect(before(a, b)).toBe(false);
	});

	test('orders two agents only by what one knew of the other', () => {
		expect.assertions(4);

		const known = tool('child', 2, 3);
		const later = tool('child', 4, 5);
		const reaction = tool('main', 7, 8);
		const parallel = tool('main', 5, 6);
		const { before } = traceOf(
			[known, later, parallel, reaction],
			[
				{ ...MAIN, horizons: [{ order: 6, agents: { child: 3 } }] },
				{ ...MAIN, id: 'child' },
			],
		);
		expect(before(known, reaction)).toBe(true);
		// The report was already on its way.
		expect(before(later, reaction)).toBe(false);
		// The report came later.
		expect(before(known, parallel)).toBe(false);
		expect(before(reaction, known)).toBe(false);
	});
});

describe('reply', () => {
	test('joins the texts of the last reply only', () => {
		expect.assertions(1);

		const { reply } = traceOf([
			said('Searching.', 1, { replyId: 'a' }),
			said('It is 4820.', 2, { replyId: 'b' }),
			said('It belongs to lee.', 3, { replyId: 'b' }),
		]);
		expect(reply).toBe('It is 4820.\n\nIt belongs to lee.');
	});

	test('keeps the answer when an operation of a script or another agent goes on', () => {
		expect.assertions(1);

		const { requested: _, ...operation } = tool('main', 2, 3);
		const { reply } = traceOf([said('Done.', 1), operation, tool('child', 4, 5)]);
		expect(reply).toBe('Done.');
	});

	test('does not join two replies that the harness gave no ID', () => {
		expect.assertions(1);

		const { reply } = traceOf([
			said('Checking.', 1, { phase: 'commentary' }),
			said('Done.', 2),
		]);
		expect(reply).toBe('Done.');
	});

	test('skips a progress note of the same reply and instructions that came later', () => {
		expect.assertions(1);

		const { reply } = traceOf([
			said('Checking.', 1, { replyId: 'a', phase: 'commentary' }),
			said('Done.', 2, { replyId: 'a', phase: 'final_answer' }),
			{
				agentId: 'main',
				order: { start: 3, end: 3 },
				type: 'message',
				from: 'system',
				label: 'date',
				text: 'It is Monday.',
			},
		]);
		expect(reply).toBe('Done.');
	});

	test('distinguishes an absent reply from empty text', () => {
		expect.assertions(2);

		const { reply: absent } = traceOf([prompt(1)]);
		expect(absent).toBeUndefined();

		const { reply: empty } = traceOf([prompt(1), said('', 2)]);
		expect(empty).toBe('');
	});

	test.for([
		[said('Checking.', 1), tool('main', 2, 3)],
		[said('Checking.', 1), prompt(2)],
		[said('Checking.', 1, { phase: 'commentary' })],
		[said('Checking.', 1, { phase: 'partial_answer' })],
		[said('Checking.', 1, { error: 'rate_limit' })],
	])('is absent for progress text %#', steps => {
		expect.assertions(1);

		const { reply } = traceOf(steps);
		expect(reply).toBeUndefined();
	});
});

function traceOf(transcript: readonly Step[], agents: readonly AgentInfo[] = [MAIN]) {
	return createTrace({ session: { errors: [] }, main: 'main', transcript, agents, gaps: [] });
}

function tool(agentId: string, start: number, end?: number) {
	return {
		order: typeof end === 'undefined' ? { start } : { start, end },
		agentId,
		type: 'tool',
		id: `${agentId}-${start}`,
		name: 'Read',
		requested: true,
	} satisfies ToolStep;
}

function said(
	text: string,
	start: number,
	fields: Pick<ReplyStep, 'replyId' | 'phase' | 'error'> = {},
) {
	return {
		...fields,
		order: { start, end: start },
		agentId: 'main',
		type: 'message',
		from: 'assistant',
		text,
	} satisfies ReplyStep;
}

function prompt(start: number) {
	return {
		order: { start, end: start },
		agentId: 'main',
		type: 'message',
		from: 'user',
		text: 'Go.',
	} satisfies Step;
}
