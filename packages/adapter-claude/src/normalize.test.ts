import { expect, test } from 'vitest';

import { decode } from './entries.ts';
import { claudeActivity } from './normalize.ts';

test('keeps nested activity in stream order across an Agent resume', () => {
	expect.assertions(5);

	const root = { type: 'assistant', parent_tool_use_id: null };
	const outer = {
		type: 'system',
		subtype: 'task_started',
		task_type: 'local_agent',
		task_id: 'outer',
		tool_use_id: 'launch',
		subagent_type: 'extract',
	};
	const inner = { type: 'assistant', agent_id: 'inner', parent_tool_use_id: 'delegate' };
	const log = [
		decode({
			...root,
			message: {
				content: [
					{
						type: 'tool_use',
						id: 'launch',
						name: 'Agent',
						input: { subagent_type: 'extract', prompt: 'Read the provider file.' },
					},
				],
			},
		}),
		decode(outer),
		decode({
			type: 'assistant',
			agent_id: 'outer',
			parent_tool_use_id: 'launch',
			message: {
				content: [
					{
						type: 'tool_use',
						name: 'Agent',
						id: 'delegate',
						input: { subagent_type: 'verify' },
					},
				],
			},
		}),
		decode({
			...outer,
			task_id: 'inner',
			parent_task_id: 'outer',
			tool_use_id: 'delegate',
			subagent_type: 'verify',
		}),
		decode({
			...inner,
			message: {
				id: 'batch',
				content: [
					{
						type: 'tool_use',
						name: 'Read',
						id: 'read',
						input: {
							file_path: 'provider.md',
							offset: 0,
							limit: 5,
							extra: { detail: true },
						},
					},
					{
						type: 'tool_use',
						name: 'mcp__data__query',
						id: 'query',
						input: { limit: 1 },
					},
				],
			},
		}),
		decode({
			...inner,
			type: 'user',
			message: {
				content: [
					{ type: 'tool_result', tool_use_id: 'query', content: 'first' },
					{ type: 'tool_result', tool_use_id: 'read', is_error: true },
				],
			},
		}),
		decode({ ...outer, tool_use_id: 'resume', run_id: 'next' }),
	];

	const { events, threads } = claudeActivity({
		main: 'root',
		log,
		tools: [{ server: 'data', tool: 'query' }],
	});
	expect(threads).toMatchObject([
		{ id: 'root' },
		{ id: 'outer', parentId: 'root', parentToolUseId: 'launch' },
		{ id: 'inner', parentId: 'outer', parentToolUseId: 'delegate' },
	]);
	const [launch] = events;
	expect(launch).toMatchObject({
		kind: 'request',
		input: { prompt: 'Read the provider file.' },
	});

	const activity = events.filter(event => event.threadId === 'inner');
	const last = activity.at(-1);
	expect(last).not.toHaveProperty('output');
	expect(activity).toMatchObject([
		{ kind: 'agent', phase: 'started', agentId: 'inner' },
		{
			kind: 'request',
			threadId: 'inner',
			messageId: 'batch',
			position: { block: 0 },
			toolUseId: 'read',
			input: { file_path: 'provider.md', offset: 0, limit: 5, extra: { detail: true } },
			actions: [{ type: 'read', path: 'provider.md' }],
		},
		{
			kind: 'request',
			threadId: 'inner',
			messageId: 'batch',
			position: { block: 1 },
			mcp: { server: 'data', tool: 'query' },
		},
		{ kind: 'completion', toolUseId: 'query', success: true },
		{ kind: 'completion', toolUseId: 'read', success: false },
	]);

	expect(events.at(-1)).toMatchObject({
		phase: 'resumed',
		agentId: 'outer',
		runId: 'next',
		toolUseId: 'resume',
	});
});

test('keeps emission order when the original launch arrives after a resume', () => {
	expect.assertions(2);

	const start = {
		type: 'system',
		subtype: 'task_started',
		task_type: 'local_agent',
		task_id: 'child',
	};
	const log = [
		decode({ ...start, run_id: 'b', tool_use_id: 'resume' }),
		decode({ ...start, run_id: 'a', tool_use_id: 'launch' }),
		decode({
			type: 'assistant',
			parent_tool_use_id: null,
			message: {
				content: [
					{
						type: 'tool_use',
						id: 'launch',
						name: 'Agent',
						input: { subagent_type: 'extract' },
					},
				],
			},
		}),
	];

	const { threads, events } = claudeActivity({ main: 'root', log, tools: [] });
	expect(threads).toMatchObject([
		{ id: 'root' },
		{ id: 'child', parentId: 'root', parentToolUseId: 'launch', agent: 'extract' },
	]);
	expect(events).toMatchObject([
		{ kind: 'agent', phase: 'resumed', runId: 'b', toolUseId: 'resume' },
		{ kind: 'agent', phase: 'started', runId: 'a', toolUseId: 'launch' },
		{ kind: 'request', toolUseId: 'launch' },
	]);
});

test('keeps unfamiliar blocks without shifting recognized requests', () => {
	expect.assertions(3);

	const extra = { type: 'new_block', details: { count: 3 } };
	const request = { type: 'tool_use', id: 'r', name: 'Read', input: { file_path: '' } };
	const value = { type: 'assistant', message: { content: [extra, request] } };

	const decoded = decode(value);
	const { events } = claudeActivity({ main: 'root', log: [decoded], tools: [] });

	expect(decoded.value).toBe(value);
	expect(events).toMatchObject([
		{ kind: 'content', content: { type: 'native', value: extra } },
		{ kind: 'request', position: { block: 1 }, toolUseId: 'r', input: { file_path: '' } },
	]);
	expect(events.at(-1)).not.toHaveProperty('actions');
});

test('keeps the native result separate from what the model saw', () => {
	expect.assertions(1);

	const value = {
		type: 'user',
		tool_use_result: { totalTokens: 42 },
		message: {
			content: [
				{ type: 'text', text: 'Context' },
				{ type: 'tool_result', tool_use_id: 'launch', content: 'Done.' },
			],
		},
	};

	const { events } = claudeActivity({ main: 'main', log: [decode(value)], tools: [] });
	expect(events).toMatchObject([
		{ kind: 'content' },
		{ kind: 'completion', output: 'Done.', nativeResult: { totalTokens: 42 } },
	]);
});

test('keeps ambiguous structured output on the native message alone', () => {
	expect.assertions(3);

	const value = {
		type: 'user',
		tool_use_result: { totalTokens: 42 },
		message: {
			content: [
				{ type: 'tool_result', tool_use_id: 'first' },
				{ type: 'tool_result', tool_use_id: 'second' },
			],
		},
	};

	const entry = decode(value);
	const { events } = claudeActivity({ main: 'main', log: [entry], tools: [] });

	expect(entry.value).toStrictEqual(value);
	expect(events).toMatchObject([
		{ kind: 'completion', toolUseId: 'first' },
		{ kind: 'completion', toolUseId: 'second' },
	]);
	expect(events.filter(event => 'nativeResult' in event)).toHaveLength(0);
});

test('keeps an unresolved child request without inventing a thread', () => {
	expect.assertions(3);

	const value = {
		type: 'assistant',
		parent_tool_use_id: 'launch',
		message: { content: [{ type: 'tool_use', name: 'Read', id: 'read', input: {} }] },
	};

	const { threads, events } = claudeActivity({ main: 'root', log: [decode(value)], tools: [] });
	expect(threads).toStrictEqual([{ id: 'root' }]);
	expect(events).toMatchObject([{ kind: 'request', parentToolUseId: 'launch' }]);
	const [request] = events;
	expect(request).not.toHaveProperty('threadId');
});
