import type { SessionRecord } from '@ascendo/core/harness';
import type { JsonObject } from 'type-fest';
import { expect, test } from 'vitest';

import { decode, type CodexEntry } from '#entries.ts';

import { codexActivity } from './index.ts';

test('uses only Codex read classifications and keeps the output of the command', async () => {
	expect.assertions(2);

	const unfamiliar = { type: 'other', cmd: 'opaque', path: 'ignored.md' };
	const item = {
		type: 'CommandExecution',
		id: 'command',
		status: 'completed',
		command: ['shell', 'opaque'],
		cwd: '{{ascendo:cwd:url}}/docs',
		aggregated_output: 'Provider: Acme',
		process_id: '4242',
		parsed_cmd: [
			{ type: 'unknown', cmd: 'cat ignored.md' },
			{ type: 'list_files', cmd: 'ls', path: null },
			{ type: 'search', cmd: 'rg code', query: 'code', path: null },
			unfamiliar,
			{
				type: 'read',
				cmd: 'cat ./provider.md',
				name: 'provider.md',
				path: './provider.md',
				extra: true,
			},
		],
	};
	const entry = decode({ type: 'event_msg', payload: { type: 'item_completed', item } });
	const { records } = await activityOf('root', [{ id: 'root', inherited: 0, entries: [entry] }]);

	expect(entry).toMatchObject({
		item: {
			parsed_cmd: [
				{ type: 'unknown' },
				{ type: 'list_files', path: null },
				{ type: 'search', path: null },
				{ type: 'unknown', value: unfamiliar },
				{ type: 'read', extra: true },
			],
		},
	});
	expect(records).toMatchObject([
		{
			kind: 'completion',
			output: [{ type: 'text', text: 'Provider: Acme' }],
			reads: ['docs/provider.md'],
		},
	]);
});

test('excludes inherited requests and links a child in either rollout order', async () => {
	expect.assertions(4);

	const request = decode({
		type: 'response_item',
		payload: {
			type: 'custom_tool_call',
			call_id: 'patch',
			namespace: 'tools',
			name: 'apply_patch',
			input: 'opaque patch',
		},
	});

	const rollouts = [
		{
			id: 'child',
			inherited: 2,
			entries: [
				decode({
					type: 'session_meta',
					payload: {
						id: 'child',
						parent_thread_id: 'root',
						agent_role: 'reader',
						subagent_history_start_ordinal: 2,
					},
				}),
				request,
				decode({
					type: 'event_msg',
					payload: {
						type: 'item_completed',
						item: {
							type: 'McpToolCall',
							server: 's',
							tool: 'query',
							id: 'call',
							arguments: { filter: { limit: 3 } },
							error: { message: 'The query failed.' },
							status: 'failed',
						},
					},
				}),
			],
		},
		{
			id: 'root',
			inherited: 0,
			entries: [
				request,
				decode({
					type: 'event_msg',
					payload: {
						type: 'item_completed',
						item: {
							type: 'SubAgentActivity',
							kind: 'started',
							id: 'launch',
							agent_thread_id: 'child',
						},
					},
				}),
			],
		},
	];

	const { threads, records, gaps } = await activityOf('root', rollouts);
	const { threads: reversed, gaps: reversedGaps } = await activityOf(
		'root',
		rollouts.toReversed(),
	);
	expect(reversed).toStrictEqual(threads.toReversed());
	expect([...gaps, ...reversedGaps]).toStrictEqual([]);

	expect(threads).toContainEqual({
		id: 'child',
		parentId: 'root',
		parentToolUseId: 'launch',
		agent: 'reader',
	});
	expect(records).toMatchObject([
		{
			kind: 'completion',
			threadId: 'child',
			success: false,
			mcp: { server: 's', tool: 'query' },
			input: { filter: { limit: 3 } },
			output: [{ type: 'text', text: 'The query failed.' }],
		},
		{
			kind: 'request',
			threadId: 'root',
			namespace: 'tools',
			format: 'text',
			input: 'opaque patch',
		},
		{ kind: 'thread', childId: 'child', toolUseId: 'launch' },
	]);
});

test('reports a subagent without a rollout', async () => {
	expect.assertions(2);

	const item = {
		type: 'SubAgentActivity',
		kind: 'started',
		id: 'spawn',
		agent_thread_id: 'lost',
	};
	const { gaps, records } = await activityOf('root', [
		{
			id: 'root',
			inherited: 0,
			entries: [decode({ type: 'event_msg', payload: { type: 'item_completed', item } })],
		},
	]);

	expect(records).toMatchObject([{ phase: 'started', childId: 'lost', toolUseId: 'spawn' }]);
	expect(gaps).toStrictEqual([{ kind: 'missing-transcript', agentId: 'lost' }]);
});

test('keeps a rejected request and subsequent interaction without changing the spawn link', async () => {
	expect.assertions(2);

	const extra = { type: 'citation', text: 'source', detail: 1 };
	const entries = [
		decode({
			type: 'response_item',
			payload: { type: 'message', role: 'assistant', content: [extra] },
		}),
		decode({
			type: 'response_item',
			payload: { type: 'function_call', name: 'query', call_id: 'q', arguments: '' },
		}),
		decode({
			type: 'response_item',
			payload: {
				type: 'reasoning',
				summary: [{ type: 'summary_text', text: 'Try another source.' }],
				content: [{ type: 'reasoning_text', text: 'Details' }],
			},
		}),
		...['started', 'interacted', 'interrupted', 'completed'].map(kind =>
			decode({
				type: 'event_msg',
				payload: {
					type: 'item_completed',
					item: { type: 'SubAgentActivity', kind, id: kind, agent_thread_id: 'child' },
				},
			}),
		),
	];

	const { records, threads } = await activityOf('root', [{ id: 'root', inherited: 0, entries }]);
	expect(records).toMatchObject([
		{ kind: 'content', content: { type: 'opaque', tag: 'citation' } },
		{ kind: 'request', inputText: '', format: 'invalid-json' },
		{ kind: 'content', content: { type: 'reasoning_summary', text: 'Try another source.' } },
		{ kind: 'content', content: { type: 'thinking', text: 'Details' } },
		{ phase: 'started' },
		{ phase: 'messaged', toolUseId: 'interacted' },
		{ phase: 'interrupted' },
		{ phase: 'completed' },
	]);

	expect(threads).toContainEqual({ id: 'child', parentId: 'root', parentToolUseId: 'started' });
});

test('keeps zero timestamps and no output that Codex did not report', async () => {
	expect.assertions(3);

	const item = { type: 'FileChange', id: 'patch', changes: [] };
	const payload = { type: 'item_completed', started_at_ms: 0, item };
	const value = { type: 'event_msg', payload };
	const decoded = decode(value);
	const { records } = await activityOf('root', [
		{ id: 'root', inherited: 0, entries: [decoded] },
	]);
	expect(records).toMatchObject([{ kind: 'completion', startedAt: '1970-01-01T00:00:00.000Z' }]);
	const [completion] = records;
	expect(completion).not.toHaveProperty('completedAtMs');
	expect(completion).not.toHaveProperty('output');
});

test('keeps a child web search as a completion without inventing a request or success', async () => {
	expect.assertions(2);

	const action = { type: 'search', queries: ['one', 'two'] };
	const results = [{ url: 'https://example.com' }];
	const item = { type: 'WebSearch', id: 'search', query: 'one', action, results };
	const entries = [
		decode({ type: 'response_item', payload: { type: 'web_search_call', action } }),
		decode({ type: 'event_msg', payload: { type: 'item_completed', item } }),
	];

	const { records } = await activityOf('root', [{ id: 'child', inherited: 0, entries }]);

	expect(records).toMatchObject([
		{
			kind: 'completion',
			threadId: 'child',
			toolUseId: 'search',
			input: { query: 'one', action },
			output: [{ type: 'structured', value: results }],
		},
	]);
	const [completion] = records;
	expect(completion).not.toHaveProperty('success');
});

test('keeps the text, the image, and the structured value of an MCP result', async () => {
	expect.assertions(2);

	const item = {
		type: 'McpToolCall',
		id: 'call',
		server: 'docs',
		tool: 'render',
		status: 'completed',
		arguments: {},
		result: {
			content: [
				{ type: 'text', text: 'Rendered.' },
				{ type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
			],
			structuredContent: { pages: 1 },
		},
	};
	const entry = decode({ type: 'event_msg', payload: { type: 'item_completed', item } });
	const { records, blobs } = await activityOf('root', [
		{
			id: 'root',
			inherited: 0,
			entries: [entry],
		},
	]);

	expect(records).toMatchObject([
		{
			output: [
				{ type: 'text', text: 'Rendered.' },
				{ type: 'blob', mediaType: 'image/png', bytes: 5 },
				{ type: 'structured', value: { pages: 1 } },
			],
		},
	]);
	expect(blobs.values().map(String).toArray()).toStrictEqual(['hello']);
});

test('omits an MCP operation with no native call ID', async () => {
	expect.assertions(1);

	const item = { type: 'McpToolCall', id: null, server: 'docs', tool: 'search', arguments: null };
	const entry = decode({ type: 'event_msg', payload: { type: 'item_completed', item } });
	const { records } = await activityOf('root', [{ id: 'root', inherited: 0, entries: [entry] }]);
	expect(records).toStrictEqual([]);
});

test('rejects a malformed MCP operation', () => {
	expect.assertions(1);

	const item = { type: 'McpToolCall', id: 'call', server: 7, tool: 'search', arguments: {} };
	const payload = { type: 'item_completed', item };

	expect(() => decode({ type: 'event_msg', payload })).toThrow('server');
});

test('names a viewed image after its request and keeps an uploaded one opaque', async () => {
	expect.assertions(1);

	const output = [
		{ type: 'input_image', image_url: 'data:image/png;base64,aGVsbG8=' },
		{ type: 'input_image', file_id: 'file-1' },
	];
	const entries = [
		{
			type: 'function_call',
			name: 'view_image',
			call_id: 'v',
			arguments: '{"path":"a/b.png"}',
		},
		{ type: 'function_call_output', call_id: 'v', output },
	].map(payload => decode({ type: 'response_item', payload }));
	const { records } = await activityOf('root', [{ id: 'root', inherited: 0, entries }]);

	expect(records).toMatchObject([
		{ kind: 'request', name: 'view_image' },
		{
			output: [
				{ type: 'blob', name: 'b.png', mediaType: 'image/png' },
				{ type: 'opaque', tag: 'input_image' },
			],
		},
	]);
});

test('keeps the report of a subagent in the thread that receives it', async () => {
	expect.assertions(1);

	const entry = decode({
		type: 'response_item',
		payload: {
			type: 'agent_message',
			author: '/root/child',
			recipient: '/root',
			content: [
				{ type: 'input_text', text: 'The pool ran out.' },
				{ type: 'encrypted_content', encrypted_content: 'hidden' },
			],
		},
	});
	const { records } = await activityOf('root', [{ id: 'root', inherited: 0, entries: [entry] }]);

	expect(records).toMatchObject([
		{
			kind: 'content',
			role: 'user',
			threadId: 'root',
			content: { type: 'text', text: 'The pool ran out.' },
		},
		{ kind: 'content', role: 'user', content: { type: 'opaque', tag: 'encrypted_content' } },
	]);
});

test('counts the owned tokens, names the sender, and keeps the phase of a message', async () => {
	expect.assertions(3);

	const usage = {
		input_tokens: 10,
		cached_input_tokens: 6,
		cache_write_input_tokens: 3,
		output_tokens: 2,
		reasoning_output_tokens: 1,
	};
	const spent = decode({
		type: 'token_usage_record',
		payload: { response_id: 'response', model: 'large', usage },
	});
	const context = decode({ type: 'turn_context', payload: { effort: 'high' } });
	const child = decode({
		type: 'session_meta',
		payload: { id: 'child', agent_path: '/root/child', parent_thread_id: 'root' },
	});
	const report = decode({
		type: 'response_item',
		payload: {
			type: 'agent_message',
			author: '/root/child',
			content: [{ type: 'input_text', text: 'Found it.' }],
		},
	});
	const answer = decode({
		type: 'response_item',
		payload: {
			type: 'message',
			role: 'assistant',
			phase: 'final_answer',
			content: [{ type: 'output_text', text: 'Done.' }],
		},
	});
	const { records, threads } = await activityOf('root', [
		{ id: 'root', inherited: 1, entries: [spent, context, spent, report, answer, spent] },
		{ id: 'child', inherited: 0, entries: [child] },
	]);

	expect(records).toMatchObject([
		{ threadId: 'root', role: 'user', sender: 'child' },
		{ threadId: 'root', messageId: 'response', role: 'assistant', phase: 'final_answer' },
	]);
	const reply = {
		id: 'response',
		model: 'large',
		usage: {
			inputTokens: 1,
			outputTokens: 2,
			cacheReadInputTokens: 6,
			cacheCreationInputTokens: 3,
		},
		reasoningTokens: 1,
		effort: 'high',
	};
	expect(threads[0]).toStrictEqual({
		id: 'root',
		usage: new Map([
			[
				'large',
				{
					inputTokens: 2,
					outputTokens: 4,
					cacheReadInputTokens: 12,
					cacheCreationInputTokens: 6,
				},
			],
		]),
		replies: [reply, reply],
		effort: 'high',
		reasoningTokens: 2,
	});
	expect(threads[1]).toMatchObject({ id: 'child', parentId: 'root', task: 'child' });
});

test('keeps the periods, the added instructions, and the start of each block', async () => {
	expect.assertions(2);

	const { records, threads } = await activityOf('root', [
		{
			id: 'root',
			inherited: 0,
			entries: [
				event('task_started', 'one', {}),
				decode({
					type: 'response_item',
					payload: {
						type: 'message',
						role: 'developer',
						content: [{ type: 'input_text', text: 'Use skills.' }],
						internal_chat_message_metadata_passthrough: {
							content_item_kinds: ['host_skills.instructions'],
						},
					},
				}),
				event('item_completed', 'two', {
					started_at_ms: 0,
					item: { type: 'AgentMessage', id: 'block' },
				}),
				decode({
					type: 'response_item',
					payload: {
						type: 'message',
						id: 'block',
						role: 'assistant',
						content: [{ type: 'output_text', text: 'Checking.' }],
					},
				}),
				event('turn_aborted', 'three', { reason: 'interrupted' }),
			],
		},
	]);
	expect(records).toMatchObject([
		{ kind: 'system', label: 'host_skills.instructions', text: 'Use skills.' },
		{ role: 'assistant', writingStartedAt: '1970-01-01T00:00:00.000Z' },
	]);
	expect(threads).toMatchObject([
		{
			periods: [
				{
					startedAt: 'one',
					endedAt: 'three',
					status: 'interrupted',
					reason: 'interrupted',
				},
			],
		},
	]);
});

function event(type: string, timestamp: string, fields: JsonObject) {
	return decode({ type: 'event_msg', timestamp, payload: { type, ...fields } });
}

test('marks where a thread lost its earlier conversation', async () => {
	expect.assertions(1);

	const item = { type: 'ContextCompaction', id: 'compaction' };
	const entry = decode({ type: 'event_msg', payload: { type: 'item_completed', item } });
	const { records } = await activityOf('root', [{ id: 'root', inherited: 0, entries: [entry] }]);
	expect(records).toMatchObject([{ kind: 'compaction', threadId: 'root' }]);
});

test('takes the message that Codex labels as the prompt', async () => {
	expect.assertions(3);

	const { records } = await activityOf('root', [
		{
			id: 'root',
			inherited: 0,
			entries: [
				messageOf('context', 'environments.environment_context'),
				messageOf('Use the skill.', 'user.text'),
				messageOf('body', 'skills.selected_skill_instructions'),
			],
		},
	]);

	const [context, prompt, skill] = records;
	expect(context).not.toHaveProperty('prompt');
	expect(prompt).toMatchObject({ prompt: true });
	expect(skill).not.toHaveProperty('prompt');
});

function messageOf(text: string, kind: string) {
	return decode({
		type: 'response_item',
		payload: {
			type: 'message',
			role: 'user',
			content: [{ type: 'input_text', text }],
			internal_chat_message_metadata_passthrough: { content_item_kinds: [kind] },
		},
	});
}

test.for([
	['an output that fills the limit', 'a'.repeat(64 * 1024), true],
	['an output that lost a part of a character at each end', 'a'.repeat(64 * 1024 - 6), true],
	['a shorter output', 'a'.repeat(60 * 1024), false],
] as const)('marks a cut command output by its size: %s', async ([, output, expected]) => {
	expect.assertions(1);

	const command = decode({
		type: 'event_msg',
		payload: {
			type: 'item_completed',
			item: {
				type: 'CommandExecution',
				id: 'command',
				status: 'completed',
				command: ['cat', 'log'],
				cwd: '/w',
				aggregated_output: output,
			},
		},
	});
	const { records } = await activityOf('root', [
		{ id: 'root', inherited: 0, entries: [command] },
	]);
	expect(records.map(record => 'truncated' in record)).toStrictEqual([expected]);
});

test.for([
	['a script of the main thread', 'root', 'await tools.exec_command({ cmd })', true],
	['a script that can leave no record', 'root', 'await tools.write_stdin({ chars })', false],
	['a script of a subagent', 'child', 'await tools.exec_command({ cmd })', false],
] as const)('tells which script only runs recorded calls: %s', async ([, id, input, expected]) => {
	expect.assertions(1);

	const payload = { type: 'custom_tool_call', name: 'exec', call_id: 'a', input };
	const entry = decode({ type: 'response_item', payload });
	const { records } = await activityOf('root', [{ id, inherited: 0, entries: [entry] }]);
	expect(records.map(record => 'relays' in record)).toStrictEqual([expected]);
});

/** Everything that the normalizer hands out one by one. */
async function activityOf(main: string, rollouts: readonly Rollout[]) {
	const records: SessionRecord[] = [];
	const blobs = new Map<string, Uint8Array>();
	const index = await codexActivity(
		main,
		{
			record(record) {
				records.push(record);
			},
			async blob(path, bytes) {
				await Promise.resolve(blobs.set(path, bytes));
			},
		},
		rollouts.map(({ id, inherited, entries }) => ({
			id,
			inherited,
			async *entries() {
				yield* await Promise.resolve(entries);
			},
		})),
	);
	return { ...index, records, blobs };
}

interface Rollout {
	readonly id: string;
	readonly inherited: number | undefined;
	readonly entries: readonly CodexEntry[];
}
