import type { CallRecord, Step } from '@ascendo/core';
import type { Invoked, SessionRecord, Thread } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import { TranscriptBuilder } from './index.ts';

const OK = [{ type: 'text', text: 'ok' }] as const;
const MAIN = { id: 'main' };
const CHILD = { id: 'child', parentId: 'main', parentToolUseId: 'spawn', agent: 'reader' };

describe('steps', () => {
	test('joins a request and its result into one step', () => {
		expect.assertions(1);

		const { transcript } = build([
			{ ...asked('main', 'read', 1), relays: true },
			{ ...returned('main', 'read', 2), success: true },
		]);
		expect(transcript).toStrictEqual([
			{
				order: { start: 1, end: 2 },
				agentId: 'main',
				requestedAt: at(1),
				returnedAt: at(2),
				type: 'tool',
				id: 'read',
				name: 'Read',
				requested: true,
				format: 'json',
				input: {},
				completed: true,
				success: true,
				output: OK,
			},
		]);
	});

	test('keeps what the agent got back apart from what the operation returned', () => {
		expect.assertions(1);

		const shown = [{ type: 'text', text: 'Exit code 0' }] as const;
		const { transcript } = build([
			asked('main', 'run', 1),
			ran('main', 'run', 1, 2),
			{ ...returned('main', 'run', 3), output: shown },
		]);
		expect(transcript).toMatchObject([
			{
				order: { start: 1, end: 2 },
				output: OK,
				shown,
				requestedAt: at(1),
				startedAt: at(1),
				endedAt: at(2),
				returnedAt: at(3),
			},
		]);
	});

	test('gives no end to an operation that went on after its first output', () => {
		expect.assertions(2);

		const { transcript } = build([
			asked('main', 'serve', 1),
			{ ...returned('main', 'serve', 2), output: [{ type: 'text', text: 'Running' }] },
			ran('main', 'serve', 1, 5),
		]);
		expect(transcript).toMatchObject([
			{ output: OK, shown: [{ type: 'text', text: 'Running' }], completed: true },
		]);
		const [serve] = transcript;
		expect(serve?.order).toStrictEqual({ start: 1 });
	});

	test('puts an operation of a script at its start and never before one that it followed', () => {
		expect.assertions(1);

		const { transcript } = build([
			asked('main', 'script', 1),
			// The harness reports each operation only when it ends.
			ran('main', 'short', 2, 3),
			ran('main', 'long', 2, 5),
			ran('main', 'later', 4, 6),
			returned('main', 'script', 7),
		]);
		expect(transcript).toMatchObject([
			{ id: 'script', requested: true, order: { start: 1, end: 8 } },
			{ id: 'long', order: { start: 2, end: 6 } },
			{ id: 'short', order: { start: 3, end: 4 } },
			{ id: 'later', order: { start: 5, end: 7 } },
		]);
	});

	test('tells when a message began to wait and when the agent got it', () => {
		expect.assertions(1);

		const { transcript } = build([
			{ ...said('main', 'Paged.', 2), role: 'assistant' },
			{ ...said('main', 'Found.', 3), sender: 'child', queuedAt: at(1) },
		]);
		expect(transcript).toMatchObject([
			{ text: 'Paged.', writtenAt: at(2) },
			{ text: 'Found.', queuedAt: at(1), receivedAt: at(3) },
		]);
	});

	test('names who wrote each message', () => {
		expect.assertions(1);

		const { transcript } = build(
			[
				{ ...said('main', 'Go.', 1), prompt: true },
				said('main', 'Skill.', 2),
				{ ...said('child', 'Read it.', 3), prompt: true },
				{ ...said('main', 'Found.', 4), sender: 'child' },
				{ ...said('main', 'Watcher ended.', 5), sender: 'task-1' },
				{ ...said('worker', 'Lint.', 6), prompt: true },
			],
			{ threads: [MAIN, CHILD, { id: 'worker' }] },
		);
		expect(transcript.map(({ order: _, ...step }) => step)).toStrictEqual([
			{ type: 'message', from: 'user', agentId: 'main', text: 'Go.', receivedAt: at(1) },
			{
				type: 'message',
				from: 'harness',
				agentId: 'main',
				text: 'Skill.',
				receivedAt: at(2),
			},
			{
				type: 'message',
				from: 'agent',
				senderId: 'main',
				agentId: 'child',
				text: 'Read it.',
				receivedAt: at(3),
			},
			{
				type: 'message',
				from: 'agent',
				senderId: 'child',
				agentId: 'main',
				text: 'Found.',
				receivedAt: at(4),
			},
			{
				type: 'message',
				from: 'harness',
				agentId: 'main',
				text: 'Watcher ended.',
				receivedAt: at(5),
			},
			{
				type: 'message',
				from: 'harness',
				agentId: 'worker',
				text: 'Lint.',
				receivedAt: at(6),
			},
		]);
	});

	test('attaches each Fake Server call to its tool call and keeps an unlinked one', () => {
		expect.assertions(1);

		const call = {
			attempt: 1,
			dispatch: 1,
			returned: 2,
			dispatchedAt: at(1),
			returnedAt: at(2),
			input: { id: 7 },
			result: { type: 'text', text: 'ok' },
		} as const;
		const { transcript } = build([asked('main', 'read', 1), returned('main', 'read', 2)], {
			calls: {
				tracker: {
					get: [
						{ ...call, toolUseId: 'read' },
						{ ...call, toolUseId: 'gone', dispatch: 3, returned: 4 },
					],
				},
			},
		});
		expect(transcript).toMatchObject([
			{ id: 'read', mcp: { server: 'tracker', tool: 'get' }, call },
			{ name: 'get', mcp: { server: 'tracker', tool: 'get' }, call: { dispatch: 3 } },
		]);
	});

	test('keeps unlinked calls of several tools in the order of their dispatch', () => {
		expect.assertions(1);

		const { transcript } = build([], {
			calls: { orders: { lookup: [callAt(3)], refund: [callAt(1), callAt(5)] } },
		});
		expect(transcript).toMatchObject([
			{ name: 'refund', call: { dispatch: 1 } },
			{ name: 'lookup', call: { dispatch: 3 } },
			{ name: 'refund', call: { dispatch: 5 } },
		]);
	});
});

function callAt(dispatch: number) {
	return {
		attempt: 1,
		dispatch,
		returned: dispatch + 1,
		dispatchedAt: at(dispatch),
		returnedAt: at(dispatch + 1),
		input: {},
		result: { type: 'text', text: 'ok' },
	} as const;
}

/** The report of the operation itself. */
function ran(threadId: string, toolUseId: string, start: number, end: number) {
	return {
		...returned(threadId, toolUseId, end),
		name: 'CommandExecution',
		startedAt: at(start),
		endedAt: at(end),
		success: true,
	} satisfies SessionRecord;
}

/** What the agent got back. */
function returned(threadId: string, toolUseId: string, second: number) {
	return {
		kind: 'completion',
		threadId,
		toolUseId,
		output: OK,
		timestamp: at(second),
	} satisfies SessionRecord;
}

describe('merge', () => {
	test('orders the threads by time and keeps the order of each thread', () => {
		expect.assertions(1);

		const { transcript } = build(
			[
				said('main', 'a', 1),
				said('main', 'c', 3),
				// The clock of one thread went back.
				said('main', 'd', 2),
				said('child', 'b', 2),
				said('child', 'e', 4),
			],
			{ threads: [MAIN, CHILD] },
		);
		expect(textsOf(transcript)).toStrictEqual(['a', 'b', 'c', 'd', 'e']);
	});

	test('places a step without a time beside the steps of its agent', () => {
		expect.assertions(1);

		const { timestamp: _, ...background } = said('child', 'background', 0);
		const { transcript } = build(
			[
				said('main', 'a', 1),
				said('main', 'c', 5),
				// The harness adds the thread of the subagent after the main one.
				background,
				said('child', 'b', 3),
			],
			{ threads: [MAIN, CHILD] },
		);
		expect(textsOf(transcript)).toStrictEqual(['a', 'background', 'b', 'c']);
	});

	test('keeps the order of arrival without a time', () => {
		expect.assertions(1);

		const { transcript } = build(
			[
				['main', 'a'],
				['child', 'b'],
				['main', 'c'],
			].map(([threadId = '', text = '']) => {
				const { timestamp: _, ...untimed } = said(threadId, text, 0);
				return untimed;
			}),
			{ threads: [MAIN, CHILD] },
		);
		expect(textsOf(transcript)).toStrictEqual(['a', 'b', 'c']);
	});
});

function said(threadId: string, text: string, second: number) {
	return {
		kind: 'content',
		threadId,
		role: 'user',
		content: { type: 'text', text },
		timestamp: at(second),
	} satisfies SessionRecord;
}

function textsOf(transcript: readonly Step[]) {
	return transcript
		.values()
		.filter(step => step.type === 'message')
		.map(({ text }) => text)
		.toArray();
}

test('gives each agent its facts and only its skills', () => {
	expect.assertions(1);

	const { agents } = build(
		[
			asked('main', 'spawn', 1),
			{
				kind: 'thread',
				threadId: 'child',
				childId: 'child',
				phase: 'failed',
				timestamp: at(2),
			},
		],
		{
			threads: [MAIN, CHILD],
			invoked: [
				{
					kind: 'skill',
					plugin: 'probe',
					name: 'triage',
					threadId: 'child',
					excerpt: 'probe:body:a',
				},
				{ kind: 'agent', name: 'reader', threadId: 'child' },
				{ kind: 'skill', name: 'compact' },
			],
		},
	);
	expect(agents).toMatchObject([
		{ id: 'main', skills: [{ name: 'compact' }], horizons: [] },
		{
			id: 'child',
			name: 'reader',
			startedBy: 'spawn',
			status: 'failed',
			skills: [{ plugin: 'probe', name: 'triage' }],
		},
	]);
});

function build(
	records: Iterable<SessionRecord>,
	{ threads = [MAIN], invoked = [], calls = {} }: Session = {},
) {
	const builder = new TranscriptBuilder();
	for (const record of records) builder.add(record);
	return builder.finish({ main: 'main', threads, invoked, calls });
}

function asked(threadId: string, toolUseId: string, second: number) {
	return {
		kind: 'request',
		threadId,
		toolUseId,
		name: 'Read',
		format: 'json',
		input: {},
		timestamp: at(second),
	} satisfies SessionRecord;
}

function at(second: number) {
	return `2026-01-01T00:00:0${second}.000Z`;
}

interface Session {
	readonly threads?: readonly Thread[];
	readonly invoked?: readonly Invoked[];
	readonly calls?: Record<string, Record<string, CallRecord<unknown, unknown>[]>>;
}
