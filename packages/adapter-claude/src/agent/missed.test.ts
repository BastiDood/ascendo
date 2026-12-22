import type { SessionMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, test } from 'vitest';

import { factsOf, missedIn } from './missed.ts';

describe(missedIn, () => {
	test('finds each message that the stream lacks with its time and its origin', () => {
		expect.assertions(1);

		const streamed = new Set(['prompt', 'call', 'answer']);
		const entries = [
			context('old'),
			{ type: 'user', uuid: 'recorded' },
			context('hook'),
			{ type: 'user', uuid: 'prompt' },
			context('skills'),
			{ type: 'assistant', uuid: 'call' },
			{
				type: 'attachment',
				uuid: 'queued',
				timestamp: '2026-01-01T00:00:00.000Z',
				attachment: {
					type: 'queued_command',
					source_uuid: 'notice',
					runId: 'run',
					origin: { kind: 'task-notification' },
				},
			},
			{
				type: 'queue-operation',
				timestamp: '2026-01-01T00:00:09.000Z',
				commandUuid: 'notice',
				reason: 'absorbed_mid_turn',
			},
			{ type: 'user', uuid: 'abandoned' },
			{ type: 'assistant', uuid: 'answer' },
		];
		const known = {
			messages: conversation(stored('recorded'), stored('notice')),
			streamed,
			facts: factsOf(entries),
		};
		const missed = missedIn(entries, known).toArray();
		expect(missed).toStrictEqual([
			{
				type: 'context',
				uuid: 'hook',
				session_id: 'session',
				parent_tool_use_id: null,
				before: 'prompt',
				label: 'skill_listing',
				text: 'Use skills.',
			},
			{
				type: 'context',
				uuid: 'skills',
				session_id: 'session',
				parent_tool_use_id: null,
				before: 'call',
				label: 'skill_listing',
				text: 'Use skills.',
			},
			{
				type: 'user',
				uuid: 'notice',
				session_id: 'session',
				parent_tool_use_id: null,
				timestamp: '2026-01-01T00:00:09.000Z',
				queuedAt: '2026-01-01T00:00:00.000Z',
				before: 'answer',
				origin: { kind: 'task-notification', runId: 'run' },
				message: { role: 'user', content: 'notice' },
			},
		]);
	});

	test('takes the whole thread of an agent that the stream leaves out', () => {
		expect.assertions(1);

		const agent = { id: 'worker', type: 'probe:code-reviewer' };
		const known = {
			messages: conversation(stored('task'), stored('reply', 'assistant')),
			streamed: new Set<string>(),
			facts: factsOf([]),
		};
		const entries = [
			{ type: 'user', uuid: 'task' },
			{ type: 'assistant', uuid: 'reply' },
		];
		const missed = missedIn(entries, known, agent);
		expect(missed.toArray()).toMatchObject([
			{ uuid: 'task', agent_id: 'worker', subagent_type: 'probe:code-reviewer' },
			{ uuid: 'reply', agent_id: 'worker', subagent_type: 'probe:code-reviewer' },
		]);
	});
});

/** A text that Claude Code adds for the model. */
function context(uuid: string) {
	return {
		type: 'attachment',
		uuid,
		sessionId: 'session',
		attachment: { type: 'skill_listing' },
		rendered: [{ content: 'Use skills.' }],
	};
}

function conversation(...messages: readonly SessionMessage[]) {
	return new Map(messages.map(message => [message.uuid, message]));
}

function stored(uuid: string, type: SessionMessage['type'] = 'user') {
	return {
		type,
		uuid,
		session_id: 'session',
		message: { role: type, content: uuid },
		parent_tool_use_id: null,
		parent_agent_id: null,
	} satisfies SessionMessage;
}
