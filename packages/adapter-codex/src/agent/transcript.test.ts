import { describe, expect, test } from 'vitest';

import { normalizeItems } from './transcript.ts';

describe(normalizeItems, () => {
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
					{ type: 'tool_use', id: 'a', name: 'web_search', input: { query: '', action } },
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

	test('turns each item into the parts of its role, merged by role', () => {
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
				parts: [
					{ type: 'thinking', text: 'A greeting.' },
					{
						type: 'tool_use',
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
						result: { type: 'text', text: 'name: greet' },
					},
				],
			},
			{
				role: 'assistant',
				parts: [
					{ type: 'tool_use', id: 'm', name: 'mcp__crm__find', input: { name: 'Ada' } },
				],
			},
			{
				role: 'user',
				parts: [
					{
						type: 'tool_result',
						toolUseId: 'm',
						result: { type: 'text', text: 'found' },
					},
				],
			},
			{
				role: 'assistant',
				parts: [
					{
						type: 'tool_use',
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

		expect(result?.parts).toStrictEqual([
			{ type: 'tool_result', toolUseId: 'c', result: { type: 'error', text: 'boom' } },
		]);
	});
});
