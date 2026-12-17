import { assert, describe, expect, test } from 'vitest';

import { normalizeItems } from './transcript.ts';

describe(normalizeItems, () => {
	test('omits hook prompts, generic tool events, and subagent activity from the Judge transcript', () => {
		expect.assertions(1);

		const messages = normalizeItems('Run.', [
			{ id: 'a', type: 'hook_prompt' },
			{ id: 'b', type: 'tool_call', tool: 'inspect' },
			{ id: 'c', type: 'function_call_output', name: 'inspect' },
			{
				id: 'spawn',
				type: 'collab_tool_call',
				tool: 'spawn_agent',
				sender_thread_id: 'parent',
				receiver_thread_ids: ['child'],
				prompt: 'Inspect.',
				agents_states: { child: { status: 'running', message: null } },
				status: 'completed',
			},
			{ id: 'd', type: 'sub_agent_activity', kind: 'completed' },
		]);
		expect(messages).toStrictEqual([{ role: 'user', parts: [{ type: 'text', text: 'Run.' }] }]);
	});

	test('keeps every query in one web action and invents no result', () => {
		expect.assertions(1);

		const action = { type: 'search', queries: ['public', 'private'] };
		const search = {
			id: 'a',
			type: 'web_search',
			call_id: 'b',
			query: 'public',
			action,
		} as const;
		expect(normalizeItems('Search.', [search]).slice(1)).toStrictEqual([
			{
				role: 'assistant',
				parts: [
					{
						type: 'tool_use',
						observedAt: 'completion',
						id: 'b',
						name: 'web_search',
						input: { query: 'public', action },
					},
				],
			},
		]);
	});

	test('keeps page actions separate from the structured results', () => {
		expect.assertions(1);

		const action = { type: 'open_page', url: 'https://example.org' };
		const results = [{ title: 'Example' }];
		const page = { id: 'a', type: 'web_search', query: '', action, results } as const;
		expect(normalizeItems('Open.', [page]).slice(1)).toStrictEqual([
			{
				role: 'assistant',
				parts: [
					{
						type: 'tool_use',
						observedAt: 'completion',
						id: 'a',
						name: 'web_search',
						input: { query: '', action },
					},
				],
			},
			{
				role: 'user',
				parts: [
					{
						type: 'tool_result',
						toolUseId: 'a',
						result: { type: 'structured', value: results },
					},
				],
			},
		]);
	});

	test('preserves item boundaries in the main conversation', () => {
		expect.assertions(1);

		const messages = normalizeItems('Greet me.', [
			{ id: 'r', type: 'reasoning', text: 'A greeting.' },
			{
				id: 'c',
				type: 'command_execution',
				command: 'cat SKILL.md',
				aggregated_output: 'name: greet',
				exit_code: 0,
				status: 'completed',
			},
			{
				id: 'm',
				type: 'mcp_tool_call',
				server: 'crm',
				tool: 'find',
				arguments: { name: 'Ada' },
				result: { content: [{ type: 'text', text: 'found' }], structured_content: null },
				status: 'completed',
			},
			{
				id: 'f',
				type: 'file_change',
				changes: [{ path: 'a.txt', kind: 'add' }],
				status: 'failed',
			},
			{ id: 't', type: 'todo_list', items: [] },
			{ id: 'a', type: 'agent_message', text: 'Hello.' },
		]);

		expect(messages).toStrictEqual([
			{ role: 'user', parts: [{ type: 'text', text: 'Greet me.' }] },
			{
				role: 'assistant',
				parts: [{ type: 'thinking', text: 'A greeting.' }],
			},
			{
				role: 'assistant',
				parts: [
					{
						type: 'tool_use',
						observedAt: 'completion',
						id: 'c',
						name: 'shell',
						input: { command: 'cat SKILL.md' },
					},
				],
			},
			{
				role: 'user',
				parts: [
					{
						type: 'tool_result',
						toolUseId: 'c',
						result: { type: 'success', text: 'name: greet' },
					},
				],
			},
			{
				role: 'assistant',
				parts: [
					{
						type: 'tool_use',
						observedAt: 'completion',
						id: 'm',
						name: 'mcp__crm__find',
						input: { name: 'Ada' },
					},
				],
			},
			{
				role: 'user',
				parts: [
					{
						type: 'tool_result',
						toolUseId: 'm',
						result: { type: 'success', text: 'found' },
					},
				],
			},
			{
				role: 'assistant',
				parts: [
					{
						type: 'tool_use',
						observedAt: 'completion',
						id: 'f',
						name: 'apply_patch',
						input: { changes: [{ path: 'a.txt', kind: 'add' }] },
					},
				],
			},
			{
				role: 'user',
				parts: [
					{
						type: 'tool_result',
						toolUseId: 'f',
						result: { type: 'error', text: 'failed' },
					},
				],
			},
			{ role: 'assistant', parts: [{ type: 'text', text: 'Hello.' }] },
		]);
	});

	test('omits text for a structured-only result', () => {
		expect.assertions(1);
		const messages = normalizeItems('Look up.', [
			{
				id: 'm',
				type: 'mcp_tool_call',
				server: 'crm',
				tool: 'find',
				arguments: {},
				result: { content: [], structured_content: { count: 1 } },
				status: 'completed',
			},
		]);
		const last = messages.at(-1);

		assert(typeof last !== 'undefined');

		expect(last.parts).toStrictEqual([
			{ type: 'tool_result', toolUseId: 'm', result: { type: 'success' } },
		]);
	});

	test('marks a command that failed as an error', () => {
		expect.assertions(1);

		const messages = normalizeItems('Run.', [
			{
				id: 'c',
				type: 'command_execution',
				command: 'exit 2',
				aggregated_output: 'boom',
				exit_code: 2,
				status: 'failed',
			},
		]);

		const result = messages.at(2);

		assert(typeof result !== 'undefined');

		expect(result.parts).toStrictEqual([
			{ type: 'tool_result', toolUseId: 'c', result: { type: 'error', text: 'boom' } },
		]);
	});
});

test('keeps commentary separate from the final answer', () => {
	expect.assertions(1);

	const messages = normalizeItems('Check.', [
		{ id: 'a', type: 'agent_message', phase: 'commentary', text: 'Checking.' },
		{ id: 'b', type: 'agent_message', phase: 'final_answer', text: 'Done.' },
	]);

	expect(messages.slice(1)).toMatchObject([
		{ phase: 'commentary', parts: [{ text: 'Checking.' }] },
		{ phase: 'final_answer', parts: [{ text: 'Done.' }] },
	]);
});
