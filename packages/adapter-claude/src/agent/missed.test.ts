import type { SessionMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, test } from 'vitest';

import { completed, missedIn } from './missed.ts';

describe(missedIn, () => {
	test('finds each message between those of the stream', () => {
		expect.assertions(2);

		const messages = [
			stored('recorded'),
			stored('prompt'),
			stored('call', 'assistant'),
			stored('notice'),
			stored('answer', 'assistant'),
		];
		const missed = missedIn(messages, new Set(['call', 'answer'])).toArray();
		expect(missed).toStrictEqual([
			{
				after: 'call',
				message: {
					type: 'user',
					uuid: 'notice',
					session_id: 'session',
					parent_tool_use_id: null,
					message: { role: 'user', content: 'notice' },
				},
			},
		]);

		const places = new Map(missed.map(({ after, message }) => [after, [message]]));
		expect(
			completed([{ uuid: 'call' }, { uuid: 'answer' }], places)
				.map(({ uuid }) => uuid)
				.toArray(),
		).toStrictEqual(['call', 'notice', 'answer']);
	});

	test('takes the whole thread of an agent that the stream leaves out', () => {
		expect.assertions(1);

		const agent = { id: 'worker', type: 'probe:code-reviewer', after: 'call' };
		const missed = missedIn(
			[stored('task'), stored('reply', 'assistant')],
			new Set<string>(),
			agent,
		);
		expect(
			missed
				.map(({ after, message: { uuid, agent_id, subagent_type } }) => ({
					after,
					uuid,
					agent_id,
					subagent_type,
				}))
				.toArray(),
		).toStrictEqual([
			{
				after: 'call',
				uuid: 'task',
				agent_id: 'worker',
				subagent_type: 'probe:code-reviewer',
			},
			{
				after: 'call',
				uuid: 'reply',
				agent_id: 'worker',
				subagent_type: 'probe:code-reviewer',
			},
		]);
	});
});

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
