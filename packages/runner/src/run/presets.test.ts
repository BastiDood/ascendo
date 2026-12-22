import type { TraceEvent, ToolRequest, Dispatch } from '@ascendo/core';
import {
	agentUsed,
	agentRequestedToolsInOrder,
	serverReceivedToolCallsInOrder,
	agentRequestedTool,
	toolExecutionCompleted,
	toolExecutionsCompletedInOrder,
} from '@ascendo/core/presets';
import { expect, test } from 'vitest';

import { createTrace } from '#run/trace.ts';

const READ = {
	kind: 'request',
	format: 'json',
	position: { source: { kind: 'log' as const }, line: 1, block: 0 },
	threadId: 'first',
	toolUseId: 'r',
	name: 'Read',
	input: { file_path: 'provider.md' },
} satisfies ToolRequest;

const QUERY = {
	...READ,
	position: { ...READ.position, line: 2 },
	toolUseId: 'q',
	name: 'native',
	mcp: { server: 'data', tool: 'query' },
	input: {},
};

const STEPS = [
	{ tool: 'Read', input: { file_path: 'provider.md' } },
	{ server: 'data', tool: 'query' },
];
const WITHIN = { agent: 'extract' };

const DELEGATED = { delegated: true } as const;
const EXECUTIONS = [
	{ action: 'read', path: 'provider.md' },
	{ server: 'data', tool: 'query', success: true },
] as const;

test('checks one delegated execution sequence without inferring requests from completions', async () => {
	expect.assertions(7);

	const read = {
		kind: 'completion',
		name: 'CommandExecution',
		toolUseId: 'command',
		threadId: 'first',
		actions: [{ type: 'read', path: 'provider.md' }],
		success: true,
		completedAtMs: 10,
		position: READ.position,
	} satisfies TraceEvent;
	const query = {
		kind: 'completion',
		name: 'McpToolCall',
		toolUseId: 'call',
		threadId: 'first',
		mcp: QUERY.mcp,
		success: true,
		position: QUERY.position,
	} satisfies TraceEvent;

	const completed = toolExecutionsCompletedInOrder({ within: DELEGATED, steps: EXECUTIONS });
	const ctx = context([read, query]);
	expect(ctx.trace.toolUses.size).toBe(0);
	await expect(completed(ctx)).resolves.toMatchObject({ score: 1 });
	const strict = toolExecutionsCompletedInOrder({
		within: DELEGATED,
		steps: EXECUTIONS,
		order: 'completion-before-start',
	});
	await expect(strict(ctx)).resolves.toMatchObject({ score: 0 });
	await expect(strict(context([read, { ...query, startedAtMs: 10 }]))).resolves.toMatchObject({
		score: 0,
	});
	await expect(strict(context([read, { ...query, startedAtMs: 11 }]))).resolves.toMatchObject({
		score: 1,
	});
	await expect(
		completed(context([read, { ...query, threadId: 'second' }])),
	).resolves.toMatchObject({ score: 0 });
	await expect(
		completed(
			context([
				{ ...read, threadId: 'root' },
				{ ...query, threadId: 'root' },
			]),
		),
	).resolves.toMatchObject({ score: 0 });
});

test('requires the read result before the next request when there is no execution clock', async () => {
	expect.assertions(3);

	const read = {
		...READ,
		actions: [{ type: 'read', path: 'provider.md' }],
	} satisfies ToolRequest;
	const result = {
		kind: 'completion',
		threadId: 'first',
		toolUseId: 'r',
		success: true,
		position: { ...READ.position, line: 3 },
	} satisfies TraceEvent;
	const done = { ...result, toolUseId: 'q', position: { ...READ.position, line: 5 } };
	const after = { ...QUERY, position: { ...QUERY.position, line: 4 } };

	const strict = toolExecutionsCompletedInOrder({
		within: DELEGATED,
		steps: EXECUTIONS,
		order: 'completion-before-start',
	});

	await expect(strict(context([read, QUERY, result, done]))).resolves.toMatchObject({ score: 0 });
	await expect(strict(context([read, result, after, done]))).resolves.toMatchObject({ score: 1 });
	await expect(
		strict(context([read, { ...result, success: false }, after, done])),
	).resolves.toMatchObject({ score: 0 });
});

test('a model-facing output alone does not establish an execution', () => {
	expect.assertions(2);

	const { trace } = context([
		QUERY,
		{
			kind: 'completion',
			threadId: QUERY.threadId,
			toolUseId: QUERY.toolUseId,
			output: [{ type: 'text', text: 'Invalid arguments' }],
			position: { ...QUERY.position, line: 3 },
		},
	]);

	expect(trace.toolUses.size).toBe(1);
	expect(trace.executions.size).toBe(0);
});

test('counts unnamed agents and one execution per operation despite a separate output', async () => {
	expect.assertions(4);

	const result = {
		kind: 'completion',
		threadId: 'first',
		toolUseId: 'r',
		position: QUERY.position,
	} satisfies TraceEvent;
	const trace = createTrace({
		main: 'root',
		messages: [],
		skills: [],
		dispatches: [],
		calls: {},
		activity: {
			threads: [
				{ id: 'root' },
				{ id: 'first', parentId: 'root' },
				{ id: 'second', parentId: 'first' },
			],
			events: [
				READ,
				{ ...result, name: 'Read' },
				{ ...result, position: { ...result.position, line: 3 } },
			],
			gaps: [],
		},
	});

	expect(agentUsed({ within: 'main', times: 1 })({ trace })).toMatchObject({ score: 1 });
	expect(agentUsed({ times: 2 })({ trace })).toMatchObject({ score: 1 });
	await expect(
		toolExecutionCompleted({ tool: 'Read', within: DELEGATED, times: 1, input: READ.input })({
			trace,
		}),
	).resolves.toMatchObject({ score: 1 });
	await expect(
		toolExecutionCompleted({ tool: 'Read', times: 0, success: false })({ trace }),
	).resolves.toMatchObject({ score: 0 });
});

test('requires one delegated instance to supply both steps', async () => {
	expect.assertions(4);

	const second = { ...QUERY, threadId: 'second' };
	const ctx = context([READ, second]);
	const grade = agentRequestedToolsInOrder({ steps: STEPS, within: WITHIN });

	await expect(agentRequestedToolsInOrder({ steps: STEPS })(ctx)).resolves.toMatchObject({
		score: 1,
	});
	const failed = await grade(ctx);
	expect(failed).toStrictEqual(await grade(context([READ])));
	expect(failed.score).toBe(0);

	const complete = context([
		READ,
		{ ...READ, threadId: 'second', position: { ...READ.position, line: 2 } },
		{ ...second, position: { ...second.position, line: 3 } },
	]);
	await expect(grade(complete)).resolves.toMatchObject({ score: 1 });
});

test('distinguishes request order from a successful return before the next request', async () => {
	expect.assertions(3);
	const result = {
		kind: 'completion',
		position: { source: { kind: 'log' as const }, line: 3, block: 0 },
		threadId: 'first',
		toolUseId: 'r',
		output: [{ type: 'text', text: 'provider' }],
		success: true,
	} satisfies TraceEvent;

	const strict = agentRequestedToolsInOrder({
		steps: STEPS,
		within: WITHIN,
		order: 'completion-before-request',
	});
	await expect(strict(context([READ, QUERY, result]))).resolves.toMatchObject({ score: 0 });
	await expect(
		strict(context([READ, result, { ...QUERY, position: { ...QUERY.position, line: 4 } }])),
	).resolves.toMatchObject({
		score: 1,
	});
	await expect(
		strict(
			context([
				READ,
				{ ...result, success: false },
				{ ...QUERY, position: { ...result.position, line: 4 } },
			]),
		),
	).resolves.toMatchObject({ score: 0 });
});

test('cannot establish a global order by concatenating rollouts', async () => {
	expect.assertions(2);

	const ctx = context([
		READ,
		{
			...QUERY,
			position: { source: { kind: 'transcript' as const, id: 'other' }, line: 1, block: 0 },
			threadId: 'second',
		},
	]);
	const repeated = context([
		READ,
		{
			...READ,
			position: { source: { kind: 'transcript' as const, id: 'other' }, line: 1, block: 0 },
			threadId: 'second',
		},
	]);
	await expect(
		agentRequestedToolsInOrder({ steps: [{ tool: 'Read' }] })(repeated),
	).resolves.toMatchObject({
		score: 1,
	});
	await expect(agentRequestedToolsInOrder({ steps: STEPS })(ctx)).resolves.toMatchObject({
		score: 0,
		rationale: 'Order is unknown across independent native histories.',
	});
});

test('matches requests by resolved server identity independently of the native name', async () => {
	expect.assertions(2);

	const ctx = context([QUERY]);
	await expect(
		agentRequestedTool({ server: 'data', tool: 'query', times: 1 })(ctx),
	).resolves.toMatchObject({ score: 1 });
	await expect(
		agentRequestedTool({ server: 'other', tool: 'query' })(ctx),
	).resolves.toMatchObject({
		score: 0,
	});
});

test('distinguishes server acceptance from calls that overlap across servers', async () => {
	expect.assertions(3);

	const first = {
		server: 'a',
		tool: 'search',
		attempt: 1,
		input: {},
		result: { type: 'text' as const, text: 'ok' },
		dispatch: 1,
		returned: 4,
	};
	const second = { ...first, server: 'b', dispatch: 2, returned: 3 };
	const ctx = context([], [second, first]);
	await expect(agentRequestedTool({ server: 'a', tool: 'search' })(ctx)).resolves.toMatchObject({
		score: 0,
	});
	const sequence = [
		{ server: 'a', tool: 'search' },
		{ server: 'b', tool: 'search' },
	];
	await expect(serverReceivedToolCallsInOrder({ steps: sequence })(ctx)).resolves.toMatchObject({
		score: 1,
	});
	await expect(
		serverReceivedToolCallsInOrder({ steps: sequence, order: 'return-before-dispatch' })(ctx),
	).resolves.toMatchObject({ score: 0 });
});

test('cannot establish absence with a missing thread or an unknown result', async () => {
	expect.assertions(2);
	await expect(
		agentRequestedTool({ tool: 'Read', success: true, times: 0 })(context([READ])),
	).resolves.toMatchObject({ score: 0 });
	await expect(
		agentRequestedTool({ tool: 'Read', times: 0, within: { threadId: 'missing' } })(
			context([]),
		),
	).resolves.toMatchObject({ score: 0 });
});

function context(events: TraceEvent[], dispatches: Dispatch[] = []) {
	const threads = [
		{ id: 'root' },
		{ id: 'first', agent: 'extract' },
		{ id: 'second', agent: 'extract' },
	];

	const trace = createTrace({
		main: 'root',
		messages: [],
		skills: [],
		calls: {},
		dispatches,
		activity: { threads, events, gaps: [] },
	});

	return { runtime: 'claude', trace };
}

test('a missing main ID cannot establish that the main thread made no requests', async () => {
	expect.assertions(2);

	const trace = createTrace({
		activity: { threads: [], events: [], gaps: [] },
		messages: [],
		skills: [],
		calls: {},
		dispatches: [],
	});

	expect(trace).not.toHaveProperty('main');
	await expect(
		agentRequestedTool({ within: 'main', tool: 'Read', times: 0 })({ trace }),
	).resolves.toMatchObject({ score: 0 });
});

test('a missing child transcript only blocks absence checks in affected scopes', async () => {
	expect.assertions(4);

	const trace = createTrace({
		main: 'root',
		messages: [],
		skills: [],
		calls: {},
		dispatches: [],
		activity: {
			events: [READ, QUERY],
			threads: [
				{ id: 'root' },
				{ id: 'child', parentId: 'root' },
				{ id: 'first', agent: 'extract' },
			],
			gaps: [{ kind: 'missing-transcript', threadId: 'child' }],
		},
	});

	await expect(
		agentRequestedTool({ within: 'main', tool: 'Read', times: 0 })({ trace }),
	).resolves.toMatchObject({ score: 1 });
	await expect(agentRequestedTool({ tool: 'Write', times: 0 })({ trace })).resolves.toMatchObject(
		{
			score: 0,
		},
	);
	const { score } = agentUsed({ agent: 'reader', within: 'main', times: 0 })({ trace });
	expect(score).toBe(0);
	await expect(
		agentRequestedToolsInOrder({ steps: STEPS, within: WITHIN })({ trace, runtime: 'claude' }),
	).resolves.toMatchObject({ score: 1 });
});
