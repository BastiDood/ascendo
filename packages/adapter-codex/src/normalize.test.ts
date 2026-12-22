import { expect, test } from 'vitest';

import { decode } from './entries.ts';
import { codexActivity } from './normalize.ts';

test('uses only Codex read classifications and keeps the output of the command', () => {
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
	const { events } = codexActivity([{ id: 'root', inherited: 0, entries: [entry] }], 'root');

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
	expect(events).toMatchObject([
		{
			kind: 'completion',
			output: [{ type: 'text', text: 'Provider: Acme' }],
			actions: [{ type: 'read', path: 'docs/provider.md' }],
		},
	]);
});

test('excludes inherited requests and links a child in either rollout order', () => {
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

	const { threads, events, gaps } = codexActivity(rollouts, 'root');
	const { threads: reversed, gaps: reversedGaps } = codexActivity(rollouts.toReversed(), 'root');
	expect(reversed).toStrictEqual(threads.toReversed());
	expect([...gaps, ...reversedGaps]).toStrictEqual([]);

	expect(threads).toContainEqual({
		id: 'child',
		parentId: 'root',
		parentToolUseId: 'launch',
		agent: 'reader',
	});
	expect(events).toMatchObject([
		{
			kind: 'completion',
			threadId: 'child',
			position: { line: 3 },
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
		{ kind: 'agent', agentId: 'child', toolUseId: 'launch' },
	]);
});

test('keeps each receiver of a spawn at its own block and reports missing rollouts', () => {
	expect.assertions(2);

	const item = {
		type: 'CollabAgentToolCall',
		id: 'spawn',
		tool: 'spawn_agent',
		status: 'completed',
		receiver_thread_ids: ['reader', 'missing'],
	};

	const { gaps, events } = codexActivity(
		[
			{
				id: 'root',
				inherited: 0,
				entries: [decode({ type: 'event_msg', payload: { type: 'item_completed', item } })],
			},
			{ id: 'reader', inherited: 0, entries: [] },
		],
		'root',
	);

	expect(events).toMatchObject([
		{ agentId: 'reader', position: { block: 0 }, toolUseId: 'spawn' },
		{ agentId: 'missing', position: { block: 1 }, toolUseId: 'spawn' },
	]);
	expect(gaps).toStrictEqual([{ kind: 'missing-transcript', threadId: 'missing' }]);
});

test('keeps a rejected request and subsequent interaction without changing the spawn link', () => {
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

	const { events, threads } = codexActivity([{ id: 'root', inherited: 0, entries }], 'root');
	expect(events).toMatchObject([
		{ kind: 'content', content: { type: 'opaque', tag: 'citation' } },
		{ kind: 'request', inputText: '', format: 'invalid-json' },
		{ kind: 'content', content: { type: 'reasoning_summary', text: 'Try another source.' } },
		{ kind: 'content', position: { block: 1 }, content: { type: 'thinking', text: 'Details' } },
		{ phase: 'started' },
		{ phase: 'interacted', toolUseId: 'interacted' },
		{ phase: 'interrupted', toolUseId: 'interrupted' },
		{ phase: 'completed' },
	]);

	expect(threads).toContainEqual({ id: 'child', parentId: 'root', parentToolUseId: 'started' });
});

test('keeps zero timestamps and no output that Codex did not report', () => {
	expect.assertions(3);

	const item = { type: 'FileChange', id: 'patch', changes: [] };
	const payload = { type: 'item_completed', started_at_ms: 0, item };
	const value = { type: 'event_msg', payload };
	const decoded = decode(value);
	const { events } = codexActivity([{ id: 'root', inherited: 0, entries: [decoded] }], 'root');
	expect(events).toMatchObject([{ kind: 'completion', startedAtMs: 0 }]);
	const [completion] = events;
	expect(completion).not.toHaveProperty('completedAtMs');
	expect(completion).not.toHaveProperty('output');
});

test('keeps a child web search as a completion without inventing a request or success', () => {
	expect.assertions(2);

	const action = { type: 'search', queries: ['one', 'two'] };
	const results = [{ url: 'https://example.com' }];
	const item = { type: 'WebSearch', id: 'search', query: 'one', action, results };
	const entries = [
		decode({ type: 'response_item', payload: { type: 'web_search_call', action } }),
		decode({ type: 'event_msg', payload: { type: 'item_completed', item } }),
	];

	const { events } = codexActivity([{ id: 'child', inherited: 0, entries }], 'root');

	expect(events).toMatchObject([
		{
			kind: 'completion',
			threadId: 'child',
			toolUseId: 'search',
			input: { query: 'one', action },
			output: [{ type: 'structured', value: results }],
		},
	]);
	const [completion] = events;
	expect(completion).not.toHaveProperty('success');
});

test('keeps the text, the image, and the structured value of an MCP result', () => {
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
	const { events, blobs } = codexActivity(
		[{ id: 'root', inherited: 0, entries: [entry] }],
		'root',
	);

	expect(events).toMatchObject([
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

test('names a viewed image after its request and keeps an uploaded one opaque', () => {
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
	const { events } = codexActivity([{ id: 'root', inherited: 0, entries }], 'root');

	expect(events).toMatchObject([
		{ kind: 'request', name: 'view_image' },
		{
			output: [
				{ type: 'blob', name: 'b.png', mediaType: 'image/png' },
				{ type: 'opaque', tag: 'input_image' },
			],
		},
	]);
});
