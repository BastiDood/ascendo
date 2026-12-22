import type { CallRecord, EvidenceGap } from '@ascendo/core';
import type { SessionRecord, Thread } from '@ascendo/core/harness';
import {
	agentRequestedTool,
	agentRequestedToolsInOrder,
	agentUsed,
	callsTo,
	serverReceivedToolCallsInOrder,
	skillUsed,
	toolExecutionCompleted,
	toolExecutionsCompletedInOrder,
} from '@ascendo/core/presets';
import { describe, expect, test } from 'vitest';

import { createTrace } from '#run/trace/index.ts';
import { TranscriptBuilder } from '#run/transcript/index.ts';

const MAIN = { id: 'main' };
const FIRST = { id: 'first', agent: 'extract', parentId: 'main', parentToolUseId: 'spawn-first' };
const SECOND = {
	id: 'second',
	agent: 'extract',
	parentId: 'main',
	parentToolUseId: 'spawn-second',
};
const THREADS = [MAIN, FIRST, SECOND];
const STEPS = [
	{ tool: 'Read', input: { path: 'provider.md' } },
	{ server: 'data', tool: 'query' },
] as const;
const WITHIN = { agent: 'extract' };

describe('causal order', () => {
	const order = agentRequestedToolsInOrder({ steps: STEPS });

	test('needs the result of a step before the request of the next one', async () => {
		expect.assertions(2);

		const { score } = await order(context([...read('main', 1, 2), ...query('main', 3, 4)]));
		expect(score).toBe(1);

		// Both requests came before either result.
		const [readStart, readEnd] = read('main', 1, 3);
		const [queryStart, queryEnd] = query('main', 2, 4);
		const parallel = await order(context([readStart, queryStart, readEnd, queryEnd]));
		expect(parallel).toMatchObject({
			score: 0,
		});
	});

	test('proves nothing for two parallel subagents, whatever their times say', async () => {
		expect.assertions(1);

		const ctx = context([
			spawn('first', 0),
			spawn('second', 0),
			...read('first', 1, 2),
			...query('second', 5, 6),
		]);
		await expect(order(ctx)).resolves.toMatchObject({
			score: 0,
		});
	});

	test('follows the start of a subagent', async () => {
		expect.assertions(2);

		const { score } = await order(
			context([...read('main', 1, 2), spawn('first', 3), ...query('first', 4, 5)]),
		);
		expect(score).toBe(1);

		// The parent read the file only after it had started the subagent.
		const { score: later } = await order(
			context([spawn('first', 1), ...read('main', 2, 3), ...query('first', 4, 5)]),
		);
		expect(later).toBe(0);
	});

	test('follows the report of a subagent, also to another subagent', async () => {
		expect.assertions(3);

		const reported = [
			spawn('first', 0),
			...read('first', 1, 2),
			said('first', 'Done.', 3),
			{ ...said('main', 'Done.', 4), role: 'user', sender: 'first' },
		] as const;
		const { score } = await order(context([...reported, ...query('main', 5, 6)]));
		expect(score).toBe(1);

		const { score: next } = await order(
			context([...reported, spawn('second', 5), ...query('second', 6, 7)]),
		);
		expect(next).toBe(1);

		// The query was already under way when the report came.
		const { score: early } = await order(
			context([
				spawn('first', 0),
				...read('first', 1, 2),
				said('first', 'Done.', 3),
				...query('main', 3, 5),
				{ ...said('main', 'Done.', 4), role: 'user', sender: 'first' },
			]),
		);
		expect(early).toBe(0);
	});

	test('follows the result of the call that waited for its subagent', async () => {
		expect.assertions(2);

		const waited = [spawn('first', 0), ...read('first', 1, 2), said('first', 'Done.', 3)];
		const { score } = await order(
			context([...waited, done('main', 'spawn-first', 4), ...query('main', 5, 6)]),
		);
		expect(score).toBe(1);

		// A background call returns at once. It brings no report.
		const { score: background } = await order(
			context([
				spawn('first', 0),
				done('main', 'spawn-first', 1),
				...read('first', 2, 3),
				said('first', 'Done.', 4),
				...query('main', 5, 6),
			]),
		);
		expect(background).toBe(0);
	});

	test('joins a subagent that ended without an answer', async () => {
		expect.assertions(2);

		const failed = [
			spawn('first', 0),
			...read('first', 1, 2),
			ended('first', 3),
			{
				...said('main', 'It failed.', 4),
				role: 'user',
				sender: 'first',
				ends: 'spawn-first',
			},
		] as const;
		const { score } = await order(context([...failed, ...query('main', 5, 6)]));
		expect(score).toBe(1);

		// The next subagent starts after the end of the first one.
		const { score: next } = await order(
			context([...failed, spawn('second', 5), ...query('second', 6, 7)]),
		);
		expect(next).toBe(1);
	});

	test('joins every agent of the call that a message ends', async () => {
		expect.assertions(1);

		const workers = [
			{ id: 'first', parentId: 'main', parentToolUseId: 'workflow' },
			{ id: 'second', parentId: 'main', parentToolUseId: 'workflow' },
		];
		const { score } = await order(
			context(
				[
					asked('main', 'workflow', 0),
					done('main', 'workflow', 1),
					said('first', 'Nothing.', 2),
					...read('second', 2, 3),
					ended('first', 3),
					ended('second', 4),
					{ ...said('main', 'Done.', 5), role: 'user', sender: 'task', ends: 'workflow' },
					...query('main', 6, 7),
				],
				{ threads: [MAIN, ...workers] },
			),
		);
		expect(score).toBe(1);
	});

	test('knows a report only once the agent got it and not while it waits', async () => {
		expect.assertions(2);

		const reported = [
			spawn('first', 0),
			...read('first', 1, 2),
			said('first', 'Done.', 3),
		] as const;
		const report = {
			...said('main', 'Done.', 6),
			role: 'user',
			sender: 'first',
			queuedAt: at(3),
		} as const;
		const { score: early } = await order(
			context([...reported, ...query('main', 4, 5), report]),
		);
		expect(early).toBe(0);

		const { score } = await order(context([...reported, report, ...query('main', 7, 8)]));
		expect(score).toBe(1);
	});

	test('ignores a message that its sender sent to another agent', async () => {
		expect.assertions(1);

		const { score } = await order(
			context([
				spawn('first', 0),
				{ ...asked('first', 'note', 1), name: 'send_message' },
				{
					kind: 'thread',
					threadId: 'first',
					childId: 'second',
					phase: 'messaged',
					toolUseId: 'note',
					timestamp: at(1),
				},
				...read('first', 2, 3),
				said('first', 'Done.', 4),
				// Without the receiver, this message could be the note.
				{ ...said('main', 'Done.', 5), role: 'user', sender: 'first' },
				...query('main', 6, 7),
			]),
		);
		expect(score).toBe(1);
	});

	test('learns from the first of two messages only what its sender knew then', async () => {
		expect.assertions(2);

		const twice = [
			spawn('first', 0),
			{ ...asked('first', 'note', 1), name: 'SendMessage', sends: true },
			...read('first', 2, 3),
			said('first', 'Done.', 4),
			// Both messages arrive late.
			{ ...said('main', 'Note.', 5), role: 'user', sender: 'first' },
		] as const;
		const { score } = await order(context([...twice, ...query('main', 6, 7)]));
		expect(score).toBe(0);

		const { score: both } = await order(
			context([
				...twice,
				{ ...said('main', 'Done.', 6), role: 'user', sender: 'first' },
				...query('main', 7, 8),
			]),
		);
		expect(both).toBe(1);
	});

	test('requires one subagent to supply the whole order', async () => {
		expect.assertions(2);

		const within = agentRequestedToolsInOrder({ steps: STEPS, within: WITHIN });
		const { score } = await within(
			context([...read('first', 1, 2), ...read('second', 1, 2), ...query('second', 3, 4)]),
		);
		expect(score).toBe(1);

		const { score: split } = await within(
			context([...read('first', 1, 2), ...query('second', 3, 4)]),
		);
		expect(split).toBe(0);
	});

	test('selects the result that a step needs', async () => {
		expect.assertions(2);

		const strict = agentRequestedToolsInOrder({
			steps: [{ tool: 'Read', success: true }, { tool: 'Write' }],
		});
		const write = { ...asked('main', 'write', 3), name: 'Write' };
		const { score } = await strict(context([...read('main', 1, 2), write]));
		expect(score).toBe(1);

		const failed = [asked('main', 'read', 1), { ...done('main', 'read', 2), success: false }];
		const { score: rejected } = await strict(context([...failed, write]));
		expect(rejected).toBe(0);
	});
});

/** The call of the main agent that starts a subagent. */
function spawn(childId: string, second: number) {
	return { ...asked('main', `spawn-${childId}`, second), name: 'Agent', sends: true } as const;
}

function said(threadId: string, text: string, second: number) {
	return {
		kind: 'content',
		threadId,
		role: 'assistant',
		content: { type: 'text', text },
		timestamp: at(second),
	} satisfies SessionRecord;
}

describe('executions', () => {
	test('orders the operations of one script by their own times', async () => {
		expect.assertions(2);

		const order = toolExecutionsCompletedInOrder({
			steps: [
				{ action: 'read', path: 'provider.md' },
				{ server: 'data', tool: 'query' },
			],
		});
		const script = [asked('main', 'script', 0)];
		const { score } = await order(
			context([...script, ran('main', 'a', 1, 2), nested('main', 'b', 3, 4)]),
		);
		expect(score).toBe(1);

		const { score: overlapping } = await order(
			context([...script, ran('main', 'a', 1, 3), nested('main', 'b', 2, 4)]),
		);
		expect(overlapping).toBe(0);
	});

	test('counts an operation that the agent did not request itself', async () => {
		expect.assertions(2);

		const ctx = context([nested('main', 'b', 1, 2)]);
		const target = { server: 'data', tool: 'query', times: 1 } as const;
		await expect(toolExecutionCompleted(target)(ctx)).resolves.toMatchObject({ score: 1 });
		await expect(agentRequestedTool(target)(ctx)).resolves.toMatchObject({ score: 0 });
	});

	test('does not count a text for the agent alone as an execution', async () => {
		expect.assertions(1);

		const { success: _, ...rejected } = done('main', 'read', 2);
		const ctx = context([asked('main', 'read', 1), rejected]);
		await expect(
			toolExecutionCompleted({ tool: 'Read', times: 0 })(ctx),
		).resolves.toMatchObject({
			score: 1,
		});
	});
});

/** A command that reads the file. */
function ran(threadId: string, toolUseId: string, start: number, end: number) {
	return {
		...done(threadId, toolUseId, end),
		name: 'CommandExecution',
		reads: ['provider.md'],
		startedAt: at(start),
		endedAt: at(end),
	} satisfies SessionRecord;
}

/** An MCP call of a script. */
function nested(threadId: string, toolUseId: string, start: number, end: number) {
	return {
		...done(threadId, toolUseId, end),
		name: 'McpToolCall',
		mcp: { server: 'data', tool: 'query' },
		startedAt: at(start),
		endedAt: at(end),
	} satisfies SessionRecord;
}

describe('counts', () => {
	test('counts direct children and all subagents', () => {
		expect.assertions(2);

		const nestedChild = { id: 'third', parentId: 'first' };
		const ctx = context([], { threads: [MAIN, FIRST, nestedChild] });
		expect(agentUsed({ within: 'main', times: 1 })(ctx)).toMatchObject({ score: 1 });
		expect(agentUsed({ times: 2 })(ctx)).toMatchObject({ score: 1 });
	});

	test('counts the skills of the selected agents', () => {
		expect.assertions(2);

		const ctx = context([], { skills: ['first', 'second'] });
		expect(skillUsed({ skill: 'compact', times: 2 })(ctx)).toMatchObject({ score: 1 });
		expect(skillUsed({ skill: 'compact', within: 'main', times: 0 })(ctx)).toMatchObject({
			score: 1,
		});
	});

	test('cannot establish absence with a missing agent or an unknown result', async () => {
		expect.assertions(3);

		const ctx = context([asked('main', 'read', 1)]);
		await expect(
			agentRequestedTool({ tool: 'Read', success: true, times: 0 })(ctx),
		).resolves.toMatchObject({ score: 0 });
		await expect(
			agentRequestedTool({ tool: 'Read', times: 0, within: { agentId: 'missing' } })(ctx),
		).resolves.toMatchObject({ score: 0 });

		const trace = createTrace({
			session: { errors: [] },
			transcript: [],
			agents: [],
			gaps: [],
		});
		await expect(
			agentRequestedTool({ within: 'main', tool: 'Read', times: 0 })({ trace }),
		).resolves.toMatchObject({ score: 0 });
	});

	test('a missing transcript only blocks absence checks in affected scopes', async () => {
		expect.assertions(4);

		const ctx = context([...read('first', 1, 2), ...query('first', 3, 4)], {
			threads: [MAIN, FIRST, { id: 'lost', parentId: 'main' }],
			gaps: [{ kind: 'missing-transcript', agentId: 'lost' }],
		});
		await expect(
			agentRequestedTool({ within: 'main', tool: 'Read', times: 0 })(ctx),
		).resolves.toMatchObject({ score: 1 });
		await expect(agentRequestedTool({ tool: 'Write', times: 0 })(ctx)).resolves.toMatchObject({
			score: 0,
		});
		expect(agentUsed({ agent: 'reader', within: 'main', times: 0 })(ctx)).toMatchObject({
			score: 0,
		});
		await expect(
			agentRequestedToolsInOrder({ steps: STEPS, within: WITHIN })(ctx),
		).resolves.toMatchObject({ score: 1 });
	});
});

function read(threadId: string, start: number, end: number) {
	return [
		asked(threadId, `read-${threadId}`, start),
		done(threadId, `read-${threadId}`, end),
	] as const;
}

function query(threadId: string, start: number, end: number) {
	const id = `query-${threadId}`;
	return [
		{ ...asked(threadId, id, start), name: 'native', mcp: { server: 'data', tool: 'query' } },
		done(threadId, id, end),
	] as const;
}

function done(threadId: string, toolUseId: string, second: number) {
	return {
		kind: 'completion',
		threadId,
		toolUseId,
		success: true,
		timestamp: at(second),
	} satisfies SessionRecord;
}

describe('fake Servers', () => {
	const call = {
		attempt: 1,
		dispatchedAt: at(1),
		returnedAt: at(2),
		input: {},
		result: { type: 'text', text: 'ok' },
	} as const;
	const calls = {
		b: { search: [{ ...call, toolUseId: 'two', dispatch: 2, returned: 3 }] },
		a: { search: [{ ...call, toolUseId: 'one', dispatch: 1, returned: 4 }] },
	};
	const steps = [
		{ server: 'a', tool: 'search' },
		{ server: 'b', tool: 'search' },
	];

	test('orders parallel agents by the acceptance at the servers', async () => {
		expect.assertions(2);

		const ctx = context([asked('first', 'one', 1), asked('second', 'two', 2)], { calls });
		await expect(serverReceivedToolCallsInOrder({ steps })(ctx)).resolves.toMatchObject({
			score: 1,
		});
		await expect(
			serverReceivedToolCallsInOrder({ steps, order: 'return-before-dispatch' })(ctx),
		).resolves.toMatchObject({ score: 0 });
	});

	test('lists the calls of one tool', () => {
		expect.assertions(1);

		const { trace } = context([], { calls });
		// @ts-expect-error -- `asc sync` types the servers of a suite
		expect(callsTo(trace, 'a', 'search')).toMatchObject([{ dispatch: 1 }]);
	});
});

function context(
	records: Iterable<SessionRecord>,
	{ threads = THREADS, skills = [], gaps = [], calls = {} }: Session = {},
) {
	const builder = new TranscriptBuilder();
	for (const record of records) builder.add(record);

	const { transcript, agents } = builder.finish({
		main: 'main',
		threads,
		invoked: skills.map(threadId => ({ kind: 'skill', name: 'compact', threadId })),
		calls,
	});
	return {
		runtime: 'claude',
		trace: createTrace({ session: { errors: [] }, main: 'main', transcript, agents, gaps }),
	} as const;
}

function ended(childId: string, second: number) {
	return {
		kind: 'thread',
		threadId: childId,
		childId,
		phase: 'failed',
		timestamp: at(second),
	} satisfies SessionRecord;
}

function asked(threadId: string, toolUseId: string, second: number) {
	return {
		kind: 'request',
		threadId,
		toolUseId,
		name: 'Read',
		format: 'json',
		input: { path: 'provider.md' },
		timestamp: at(second),
	} satisfies SessionRecord;
}

function at(second: number) {
	return `2026-01-01T00:00:0${second}.000Z`;
}

interface Session {
	readonly threads?: readonly Thread[];
	/** The IDs of the agents that ran `compact`. */
	readonly skills?: readonly string[];
	readonly gaps?: readonly EvidenceGap[];
	readonly calls?: Record<string, Record<string, CallRecord<unknown, unknown>[]>>;
}
