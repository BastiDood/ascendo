import type { ServerTool } from '@ascendo/core';
import type { SessionRecord } from '@ascendo/core/harness';
import type { JsonObject } from 'type-fest';
import { assert, expect, test } from 'vitest';

import { decode, type ClaudeEntry, type Fact } from './entries.ts';
import { claudeActivity } from './normalize.ts';

test('normalizes `Task` to `Agent` without changing nested activity across a resume', async () => {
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
						name: 'Task',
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

	const { records, threads } = await activityOf({
		main: 'root',
		log,
		tools: [{ server: 'data', tool: 'query' }],
	});
	expect(threads).toMatchObject([
		{ id: 'root' },
		{ id: 'outer', parentId: 'root', parentToolUseId: 'launch' },
		{ id: 'inner', parentId: 'outer', parentToolUseId: 'delegate' },
	]);
	const [launch] = records;
	expect(launch).toMatchObject({
		kind: 'request',
		name: 'Agent',
		input: { prompt: 'Read the provider file.' },
	});

	const activity = records.filter(record => record.threadId === 'inner');
	const last = activity.at(-1);
	expect(last).not.toHaveProperty('output');
	expect(activity).toMatchObject([
		{ kind: 'thread', phase: 'started', childId: 'inner' },
		{
			kind: 'request',
			threadId: 'inner',
			messageId: 'batch',
			toolUseId: 'read',
			input: { file_path: 'provider.md', offset: 0, limit: 5, extra: { detail: true } },
			reads: ['provider.md'],
		},
		{
			kind: 'request',
			threadId: 'inner',
			messageId: 'batch',
			mcp: { server: 'data', tool: 'query' },
		},
		{ kind: 'completion', toolUseId: 'query', success: true },
		{ kind: 'completion', toolUseId: 'read', success: false },
	]);

	expect(records.at(-1)).toMatchObject({
		kind: 'thread',
		childId: 'outer',
		toolUseId: 'resume',
	});
});

test('keeps emission order when the original launch arrives after a resume', async () => {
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

	const { threads, records } = await activityOf({ main: 'root', log, tools: [] });
	expect(threads).toMatchObject([
		{ id: 'root' },
		{ id: 'child', parentId: 'root', parentToolUseId: 'launch', agent: 'extract' },
	]);
	expect(records).toMatchObject([
		{ kind: 'thread', phase: 'started', toolUseId: 'resume' },
		{ kind: 'thread', phase: 'started', toolUseId: 'launch' },
		{ kind: 'request', toolUseId: 'launch' },
	]);
});

test('keeps the place of an unfamiliar block without its bytes', async () => {
	expect.assertions(2);

	const extra = { type: 'new_block', details: { count: 3 } };
	const request = { type: 'tool_use', id: 'r', name: 'Read', input: { file_path: '' } };
	const value = { type: 'assistant', message: { content: [extra, request] } };
	const { records } = await activityOf({ main: 'root', log: [decode(value)], tools: [] });
	expect(records).toMatchObject([
		{ kind: 'content', content: { type: 'opaque', tag: 'new_block' } },
		{ kind: 'request', toolUseId: 'r', input: { file_path: '' } },
	]);
	expect(records.at(-1)).not.toHaveProperty('reads');
});

test('keeps the names of loaded tools and points to the image that a read returned', async () => {
	expect.assertions(3);

	const image = {
		type: 'image',
		source: { type: 'base64', media_type: 'image/png', data: 'aGVsbG8=' },
	};
	const read = {
		type: 'assistant',
		message: {
			content: [
				{
					type: 'tool_use',
					id: 'read',
					name: 'Read',
					input: { file_path: String.raw`C:\work\chart.png` },
				},
			],
		},
	};
	const value = {
		type: 'user',
		tool_use_result: { file: { base64: 'aGVsbG8=' } },
		message: {
			content: [
				{
					type: 'tool_result',
					tool_use_id: 'read',
					content: [
						{ type: 'text', text: 'Page 1' },
						{ type: 'tool_reference', tool_name: 'Task' },
						{ type: 'tool_reference', tool_name: 'mcp__data__query' },
						image,
					],
				},
			],
		},
	};

	const { records, blobs } = await activityOf({
		main: 'main',
		log: [decode(read), decode(value)],
		tools: [],
	});
	const [blob] = blobs;
	assert(typeof blob !== 'undefined');
	const [path, bytes] = blob;
	expect(records).toMatchObject([
		{ kind: 'request' },
		{
			kind: 'completion',
			output: [
				{ type: 'text', text: 'Page 1' },
				{ type: 'structured', value: { tool: 'Agent' } },
				{ type: 'structured', value: { tool: 'mcp__data__query' } },
				{ type: 'blob', path, name: 'chart.png', mediaType: 'image/png', bytes: 5 },
			],
		},
	]);
	expect(path.endsWith('.png')).toBe(true);
	expect(String(bytes)).toBe('hello');
});

test('keeps an unresolved child request without inventing a thread', async () => {
	expect.assertions(3);

	const value = {
		type: 'assistant',
		parent_tool_use_id: 'launch',
		message: { content: [{ type: 'tool_use', name: 'Read', id: 'read', input: {} }] },
	};

	const { threads, records } = await activityOf({
		main: 'root',
		log: [decode(value)],
		tools: [],
	});
	expect(threads).toStrictEqual([{ id: 'root' }]);
	expect(records).toMatchObject([{ kind: 'request', toolUseId: 'read' }]);
	const [request] = records;
	expect(request).not.toHaveProperty('threadId');
});

test('reads the tokens and the phase of a reply from its last line in the history', async () => {
	expect.assertions(2);

	const written = decode({
		type: 'assistant',
		message: { id: 'reply', content: [{ type: 'text', text: 'Done.' }] },
	});
	const { records, threads } = await activityOf({
		main: 'root',
		log: [written],
		tools: [],
		facts: [
			replyOf('older', 9, 'end_turn'),
			replyOf('reply', 1, null),
			replyOf('reply', 5, 'end_turn'),
		],
	});

	expect(records).toMatchObject([{ kind: 'content', phase: 'final_answer' }]);
	expect(threads).toStrictEqual([
		{
			id: 'root',
			usage: new Map([
				[
					'large',
					{
						inputTokens: 1,
						outputTokens: 5,
						cacheReadInputTokens: 0,
						cacheCreationInputTokens: 0,
					},
				],
			]),
			replies: [
				{
					id: 'reply',
					model: 'large',
					usage: {
						inputTokens: 1,
						outputTokens: 5,
						cacheReadInputTokens: 0,
						cacheCreationInputTokens: 0,
					},
					reasoningTokens: 2,
					effort: 'high',
					stopReason: 'end_turn',
				},
			],
			effort: 'high',
			reasoningTokens: 2,
		},
	]);
});

test('keeps every moment of a call that the log and the history tell', async () => {
	expect.assertions(2);

	const { records, threads } = await activityOf({
		main: 'root',
		log: [
			spoken('user', 'Go.', { uuid: 'prompt', timestamp: second(0) }),
			decode({
				type: 'assistant',
				uuid: 'block',
				timestamp: second(4),
				message: {
					id: 'reply',
					content: [{ type: 'tool_use', name: 'Write', id: 'write', input: {} }],
				},
			}),
			decode({
				type: 'user',
				timestamp: second(6),
				message: { content: [{ type: 'tool_result', tool_use_id: 'write' }] },
				tool_use_result: { content: 'text', structuredPatch: [1] },
			}),
			decode({
				type: 'result',
				subtype: 'success',
				terminal_reason: 'completed',
				duration_ms: 7000,
				written_at: second(8),
				permission_denials: [],
			}),
		],
		tools: [],
		facts: [
			{
				type: 'user',
				uuid: 'prompt',
				timestamp: second(1),
				sentAtMs: Date.parse(second(0)),
			},
			{ type: 'api-request', id: 'request', timestamp: second(2) },
			{
				...replyOf('reply', 1, 'tool_use'),
				uuid: 'block',
				timestamp: second(4),
				toolInputStreamMs: 1000,
				requestRef: 'request',
			},
			{ type: 'call-started', toolUseId: 'write', timestamp: second(5) },
		],
	});
	expect(records).toMatchObject([
		{ queuedAt: second(0), timestamp: second(1) },
		{ writingStartedAt: second(3), timestamp: second(4), startedAt: second(5) },
		{ timestamp: second(6), details: { structuredPatch: [1] } },
	]);
	expect(threads).toMatchObject([
		{
			periods: [
				{
					startedAt: second(1),
					endedAt: second(8),
					status: 'completed',
					reason: 'completed',
				},
			],
			replies: [{ calledAt: second(2) }],
		},
	]);
});

function second(value: number) {
	return `2026-01-01T00:00:0${value}.000Z`;
}

function replyOf(id: string, output: number, stop: string | null) {
	return {
		type: 'assistant',
		uuid: id,
		effort: 'high',
		message: {
			id,
			model: 'large',
			stop_reason: stop,
			usage: {
				input_tokens: 1,
				output_tokens: output,
				cache_read_input_tokens: 0,
				cache_creation_input_tokens: 0,
				output_tokens_details: { thinking_tokens: 2 },
			},
		},
	} satisfies Fact;
}

test('takes the sender of a message from its origin', async () => {
	expect.assertions(3);

	const started = {
		type: 'system',
		subtype: 'task_started',
		task_id: 'watch',
		run_id: 'run',
		task_type: 'monitor',
		tool_use_id: 'monitor',
	};
	const { records } = await activityOf({
		main: 'root',
		log: [
			decode(started),
			spoken('user', 'report', {
				origin: { kind: 'peer', from: 'child' },
				queuedAt: '2026-01-01T00:00:00.000Z',
			}),
			spoken('user', 'notice', { origin: { kind: 'task-notification', runId: 'run' } }),
			spoken('user', 'skill', {}),
		],
		tools: [],
	});
	const [report, notice, skill] = records;
	expect(report).toMatchObject({
		sender: 'child',
		queuedAt: '2026-01-01T00:00:00.000Z',
	});
	expect(notice).toMatchObject({ sender: 'watch', ends: 'monitor' });
	expect(skill).not.toHaveProperty('sender');
});

test('puts a message that the stream left out before the one that follows it', async () => {
	expect.assertions(1);

	const { records } = await activityOf({
		main: 'root',
		log: [
			spoken('assistant', 'page', { uuid: 'page' }),
			spoken('assistant', 'answer', { uuid: 'answer' }),
			spoken('user', 'report', { before: 'answer' }),
			spoken('user', 'notice', { before: 'answer' }),
		],
		tools: [],
	});
	expect(records).toMatchObject([
		{ content: { text: 'page' } },
		{ content: { text: 'report' } },
		{ content: { text: 'notice' } },
		{ content: { text: 'answer' } },
	]);
});

test('marks where a thread lost its earlier conversation', async () => {
	expect.assertions(1);

	const boundary = decode({ type: 'system', subtype: 'compact_boundary', compact_metadata: {} });
	const { records } = await activityOf({ main: 'root', log: [boundary], tools: [] });
	expect(records).toMatchObject([{ kind: 'compaction', threadId: 'root' }]);
});

test('tells a refused call, an allowed one, and an interrupted one from a failure', async () => {
	expect.assertions(4);

	const results = [
		{ id: 'refused', result: 'Permission denied.', decision: 'reject' },
		{ id: 'listed', result: 'Permission denied.', decision: 'reject' },
		{ id: 'allowed', result: 'Broken.', decision: 'accept' },
		{ id: 'cut', result: { interrupted: true }, decision: 'accept' },
	].map(({ id, result, decision }) =>
		decode({
			type: 'user',
			tool_use_result: result,
			tool_result_meta: [
				{ id, permission_decision: { decision, reason_type: 'classifier' } },
			],
			message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true }] },
		}),
	);
	const denial = decode({
		type: 'system',
		subtype: 'permission_denied',
		tool_use_id: 'refused',
		decision_reason_type: 'rule',
		decision_reason: 'The rule forbids it.',
	});
	const denials = ['refused', 'listed'].map(id => ({ tool_use_id: id }));
	const end = decode({ type: 'result', permission_denials: denials });
	const { records } = await activityOf({
		main: 'root',
		log: [denial, ...results, end],
		tools: [],
	});

	const [refused, listed, allowed, cut] = records;
	expect(refused).toMatchObject({
		permission: { decision: 'denied', by: 'rule', reason: 'The rule forbids it.' },
	});
	expect(listed).toMatchObject({ permission: { decision: 'denied' } });
	expect(allowed).toMatchObject({
		success: false,
		permission: { decision: 'allowed', by: 'classifier' },
	});
	expect(cut).toMatchObject({ interrupted: true });
});

test('tells the prompt from an added message and marks a withdrawn or failed reply', async () => {
	expect.assertions(5);

	const { records } = await activityOf({
		main: 'root',
		log: [
			spoken('user', 'prompt', { origin: { kind: 'human' } }),
			spoken('user', 'skill', {}),
			spoken('assistant', 'first', { uuid: 'a' }),
			spoken('assistant', 'second', { uuid: 'b', supersedes: ['a'] }),
			spoken('assistant', 'limit', { error: 'rate_limit' }),
		],
		tools: [],
	});

	const [prompt, skill, withdrawn, kept, failed] = records;
	expect(prompt).toMatchObject({ prompt: true });
	expect(skill).not.toHaveProperty('prompt');
	expect(withdrawn).toMatchObject({ withdrawn: true });
	expect(kept).not.toHaveProperty('withdrawn');
	expect(failed).toMatchObject({ error: 'rate_limit' });
});

test('takes the first message of a subagent as its prompt', async () => {
	expect.assertions(1);

	const child = { agent_id: 'child' };
	const { records } = await activityOf({
		main: 'root',
		log: [spoken('user', 'task', child), spoken('user', 'reminder', child)],
		tools: [],
	});
	expect(records.map(record => 'prompt' in record)).toStrictEqual([true, false]);
});

test('reports each hook event and each call that no thread made', async () => {
	expect.assertions(1);

	const input = { command: 'cat notes.md' };
	const hook = { type: 'hook' };
	const { records } = await activityOf({
		main: 'root',
		log: [
			decode({ type: 'system', subtype: 'hook_started', hook_event: 'Stop' }),
			decode({ ...hook, input: { hook_event_name: 'PreToolUse', tool_input: input } }),
			decode({
				...hook,
				input: {
					hook_event_name: 'PostToolUse',
					tool_input: input,
					tool_response: 'Notes',
				},
			}),
			decode({ ...hook, input: { hook_event_name: 'UserPromptExpansion' } }),
			decode({ ...hook, input: { hook_event_name: 'PreCompact' } }),
		],
		tools: [],
	});
	expect(records).toStrictEqual([
		{ kind: 'hook', event: 'Stop' },
		{ kind: 'hidden', input, output: null },
		{ kind: 'hidden', input, output: 'Notes' },
		{ kind: 'hook', event: 'PreCompact' },
	]);
});

function spoken(type: string, text: string, fields: JsonObject) {
	return decode({
		type,
		parent_tool_use_id: null,
		message: { id: text, role: type, content: [{ type: 'text', text }] },
		...fields,
	});
}

test('links the agents of a workflow to its call and reports their end', async () => {
	expect.assertions(2);

	const progress = ['start', 'done'].map(state =>
		decode({
			type: 'system',
			subtype: 'task_progress',
			tool_use_id: 'workflow',
			workflow_progress: [
				{ type: 'workflow_phase' },
				{ type: 'workflow_agent', agentId: 'worker', agentType: 'probe:lint', state },
			],
		}),
	);
	const launch = decode({
		type: 'assistant',
		message: { content: [{ type: 'tool_use', id: 'workflow', name: 'Workflow', input: {} }] },
	});
	const { records, threads } = await activityOf({
		main: 'root',
		log: [launch, ...progress],
		tools: [],
	});
	expect(threads).toMatchObject([
		{ id: 'root' },
		{ id: 'worker', agent: 'probe:lint', parentId: 'root', parentToolUseId: 'workflow' },
	]);
	expect(records.slice(1)).toStrictEqual([
		{ kind: 'thread', threadId: 'worker', childId: 'worker', phase: 'completed' },
	]);
});

test('marks a call that sends a message to another agent', async () => {
	expect.assertions(1);

	const calls = ['SendMessage', 'SubagentHandback', 'Read'].map(name =>
		decode({
			type: 'assistant',
			message: { content: [{ type: 'tool_use', id: name, name, input: {} }] },
		}),
	);
	const { records } = await activityOf({ main: 'root', log: calls, tools: [] });
	expect(records.map(record => 'sends' in record)).toStrictEqual([true, true, false]);
});

/** Everything that the normalizer hands out one by one. */
async function activityOf({ log, facts = [], ...session }: Session) {
	const records: SessionRecord[] = [];
	const blobs = new Map<string, Uint8Array>();
	const index = await claudeActivity(
		{ ...session, log: () => log, facts: () => facts },
		{
			record(record) {
				records.push(record);
			},
			async blob(path, bytes) {
				await Promise.resolve(blobs.set(path, bytes));
			},
		},
	);
	return { ...index, records, blobs };
}

interface Session {
	readonly main: string;
	readonly log: readonly ClaudeEntry[];
	readonly tools: readonly ServerTool[];
	readonly facts?: readonly Fact[];
}
