import { expect, test } from 'vitest';

import type { TraceEvent, ToolRequest, Dispatch } from '#contract/trace.ts';
import { createTrace } from '#run/trace.ts';

import { agentUsed, toolsUsedInOrder, toolsCalledInOrder, toolUsed } from './index.ts';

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

test('a model-facing output alone does not establish an execution', () => {
	expect.assertions(2);

	const { trace } = context([
		QUERY,
		{
			kind: 'completion',
			threadId: QUERY.threadId,
			toolUseId: QUERY.toolUseId,
			output: 'Invalid arguments',
			position: { ...QUERY.position, line: 3 },
		},
	]);

	expect(trace.toolUses.size).toBe(1);
	expect(trace.executions.size).toBe(0);
});

test('requires one delegated instance to supply both steps', async () => {
	expect.assertions(4);

	const second = { ...QUERY, threadId: 'second' };
	const ctx = context([READ, second]);
	const grade = toolsUsedInOrder({ steps: STEPS, within: WITHIN });

	await expect(toolsUsedInOrder({ steps: STEPS })(ctx)).resolves.toMatchObject({ score: 1 });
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
		output: 'provider',
		success: true,
	} satisfies TraceEvent;

	const strict = toolsUsedInOrder({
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
	await expect(toolsUsedInOrder({ steps: [{ tool: 'Read' }] })(repeated)).resolves.toMatchObject({
		score: 1,
	});
	await expect(toolsUsedInOrder({ steps: STEPS })(ctx)).resolves.toMatchObject({
		score: 0,
		rationale: 'Order is unknown across independent native histories.',
	});
});

test('distinguishes server acceptance from calls that overlap across servers', async () => {
	expect.assertions(2);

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
	const sequence = [
		{ server: 'a', tool: 'search' },
		{ server: 'b', tool: 'search' },
	];
	await expect(toolsCalledInOrder({ steps: sequence })(ctx)).resolves.toMatchObject({ score: 1 });
	await expect(
		toolsCalledInOrder({ steps: sequence, order: 'return-before-dispatch' })(ctx),
	).resolves.toMatchObject({ score: 0 });
});

test('cannot establish absence with a missing thread or an unknown result', async () => {
	expect.assertions(2);
	await expect(
		toolUsed({ tool: 'Read', success: true, times: 0 })(context([READ])),
	).resolves.toMatchObject({ score: 0 });
	await expect(
		toolUsed({ tool: 'Read', times: 0, within: { threadId: 'missing' } })(context([])),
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
		toolUsed({ within: 'main', tool: 'Read', times: 0 })({ trace }),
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
		toolUsed({ within: 'main', tool: 'Read', times: 0 })({ trace }),
	).resolves.toMatchObject({ score: 1 });
	await expect(toolUsed({ tool: 'Write', times: 0 })({ trace })).resolves.toMatchObject({
		score: 0,
	});
	const { score } = agentUsed({ agent: 'reader', within: 'main', times: 0 })({ trace });
	expect(score).toBe(0);
	await expect(
		toolsUsedInOrder({ steps: STEPS, within: WITHIN })({ trace, runtime: 'claude' }),
	).resolves.toMatchObject({ score: 1 });
});
