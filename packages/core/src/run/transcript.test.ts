import { describe, expect, test } from 'vitest';

import { createTranscript, suiteCalls } from './transcript.ts';

describe('transcript indexes', () => {
	test('takes the reply from the last assistant message and collects every tool use', () => {
		expect.assertions(3);

		const { reply, toolUses } = createTranscript({
			messages: [
				{ role: 'user', parts: [{ type: 'text', text: 'Who owns the Safari bug?' }] },
				{
					role: 'assistant',
					parts: [
						{ type: 'text', text: 'Searching.' },
						{
							type: 'tool_use',
							id: 'a',
							name: 'mcp__tracker__search_issues',
							input: { query: 'Safari' },
						},
					],
				},
				{
					role: 'user',
					parts: [
						{
							type: 'tool_result',
							toolUseId: 'a',
							result: { type: 'text', text: '4820' },
						},
					],
				},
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
		expect(toolUses).toStrictEqual([
			{ id: 'a', name: 'mcp__tracker__search_issues', input: { query: 'Safari' } },
		]);
		expect(Object.isFrozen(toolUses)).toBe(true);
	});

	test('gives an empty reply when the assistant never answered', () => {
		expect.assertions(1);

		const { reply } = createTranscript({
			messages: [{ role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
			calls: {},
			skills: [],
		});

		expect(reply).toBe('');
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
