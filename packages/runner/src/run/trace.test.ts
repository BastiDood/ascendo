import type { ToolRequest } from '@ascendo/core';
import { describe, expect, test } from 'vitest';

import { createTrace, suiteCalls } from './trace.ts';

const empty = {
	main: 'root',
	dispatches: [],
	activity: { threads: [{ id: 'root' }], events: [], gaps: [] },
};

describe('main conversation', () => {
	test('does not promote progress text to a reply before or after a Tool result', () => {
		expect.assertions(2);

		const run = { ...empty, calls: {}, skills: [] };

		const request = {
			role: 'assistant',
			parts: [
				{ type: 'text', text: 'Checking.' },
				{ type: 'tool_use', id: 'lookup', name: 'Read', input: {} },
			],
		} as const;
		const { reply: pending } = createTrace({ ...run, messages: [request] });
		const progress = {
			role: 'assistant',
			parts: [{ type: 'text', text: 'Checking.' }],
		} as const;
		const result = {
			role: 'user',
			parts: [{ type: 'tool_result', toolUseId: 'lookup', result: { type: 'success' } }],
		} as const;
		const { reply: after } = createTrace({ ...run, messages: [progress, result] });

		expect(pending).toBeUndefined();
		expect(after).toBeUndefined();
	});

	test('excludes earlier assistant text from the reply', () => {
		expect.assertions(1);

		const { reply } = createTrace({
			...empty,
			messages: [
				{ role: 'user', parts: [{ type: 'text', text: 'Who owns the Safari bug?' }] },
				{ role: 'assistant', parts: [{ type: 'text', text: 'Searching.' }] },
				{ role: 'user', parts: [{ type: 'text', text: 'Any update?' }] },
				{
					role: 'assistant',
					parts: [
						{ type: 'thinking', text: 'It is 4820.' },
						{ type: 'text', text: 'Issue 4820 belongs to lee.' },
					],
				},
			],
			calls: {},
			skills: [],
		});

		expect(reply).toBe('Issue 4820 belongs to lee.');
	});

	test.for([
		{ phase: 'commentary' },
		{ phase: 'partial_answer' },
		{ error: 'rate_limit' },
	] as const)('excludes non-final assistant text for %o', metadata => {
		expect.assertions(1);
		const { reply } = createTrace({
			...empty,
			messages: [
				{
					role: 'assistant',
					...metadata,
					parts: [{ type: 'text', text: 'Checking.' }],
				},
			],
			calls: {},
			skills: [],
		});

		expect(reply).toBeUndefined();
	});

	test('distinguishes an absent reply from empty text', () => {
		expect.assertions(2);

		const { reply } = createTrace({
			...empty,
			messages: [{ role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
			calls: {},
			skills: [],
		});

		expect(reply).toBeUndefined();

		const { reply: answered } = createTrace({
			...empty,
			messages: [{ role: 'assistant', parts: [{ type: 'text', text: '' }] }],
			calls: {},
			skills: [],
		});
		expect(answered).toBe('');
	});
});

describe(suiteCalls, () => {
	test('gives each tool of a server that the session did not get no call', () => {
		expect.assertions(1);

		const tracker = { id: 'tracker', tools: [{ name: 'get_issue' }] };
		const docs = { id: 'docs', tools: [{ name: 'search' }, { name: 'read' }] };
		const recorded = { tracker: { get_issue: [{ attempt: 1 }] } };

		expect(suiteCalls([tracker, docs], recorded)).toStrictEqual({
			tracker: { get_issue: [{ attempt: 1 }] },
			docs: { search: [], read: [] },
		});
	});
});

test('keeps the declared Tool identity when a dispatch with the same ID disagrees', () => {
	expect.assertions(2);

	const request = {
		kind: 'request',
		format: 'json',
		position: { source: { kind: 'log' }, line: 3, block: 0 },
		threadId: 'root',
		toolUseId: 'lookup',
		name: 'mcp__docs__read',
		input: {},
		mcp: { server: 'docs', tool: 'read' },
	} satisfies ToolRequest;
	const { toolUses, dispatches } = createTrace({
		...empty,
		messages: [],
		skills: [],
		calls: {},
		activity: { ...empty.activity, events: [request] },
		dispatches: [
			{
				server: 'tracker',
				tool: 'read',
				toolUseId: 'lookup',
				dispatch: 1,
				returned: 2,
				attempt: 1,
				input: {},
				result: { type: 'text', text: 'ok' },
			},
		],
	});

	expect(toolUses.values().toArray()).toMatchObject([
		{ mcp: { server: 'docs', tool: 'read' }, dispatches: [] },
	]);
	expect(dispatches).toHaveLength(1);
});

test('keeps independent histories unordered and ambiguous dispatch IDs unlinked', () => {
	expect.assertions(3);

	const spawn = {
		kind: 'request',
		format: 'json',
		position: { source: { kind: 'transcript' as const, id: 'root' }, line: 1, block: 0 },
		threadId: 'root',
		name: 'spawn',
		toolUseId: 'spawn',
		input: {},
	} satisfies ToolRequest;
	const child = {
		...spawn,
		position: { source: { kind: 'transcript' as const, id: 'child' }, line: 1, block: 0 },
		threadId: 'child',
		toolUseId: 'same',
		name: 'query',
	};
	const sibling = {
		...child,
		position: { source: { kind: 'transcript' as const, id: 'sibling' }, line: 1, block: 0 },
		threadId: 'sibling',
	};
	const dispatch = {
		server: 'data',
		tool: 'query',
		toolUseId: 'same',
		dispatch: 1,
		returned: 2,
		attempt: 1,
		input: {},
		result: { type: 'text' as const, text: 'ok' },
	};

	const trace = createTrace({
		main: 'root',
		messages: [],
		skills: [],
		calls: {},
		dispatches: [dispatch],
		activity: {
			threads: [
				{ id: 'root' },
				{ id: 'child', parentId: 'root', parentToolUseId: 'spawn' },
				{ id: 'sibling' },
			],
			events: [
				spawn,
				child,
				sibling,
				{
					...child,
					position: { ...child.position, line: 2 },
					kind: 'completion',
					success: true,
					status: 'completed',
					exitCode: 0,
				},
				{
					...child,
					position: { ...child.position, line: 4 },
					kind: 'completion',
					output: [{ type: 'text', text: 'ok' }],
				},
			],
			gaps: [],
		},
	});
	expect(trace.compare(spawn, child)).toBe('unknown');
	expect(
		trace.toolUses
			.values()
			.toArray()
			.filter(({ dispatches }) => dispatches.length > 0),
	).toHaveLength(0);
	expect(
		trace.toolUses
			.values()
			.toArray()
			.filter(({ completions }) => completions.some(({ success }) => success === true)),
	).toMatchObject([
		{
			request: { threadId: 'child' },
			completions: [
				{ status: 'completed', exitCode: 0 },
				{ output: [{ type: 'text', text: 'ok' }] },
			],
		},
	]);
});
