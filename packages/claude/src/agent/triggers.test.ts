import { describe, expect, test } from 'vitest';

import { collectInvoked } from './triggers.ts';

describe(collectInvoked, () => {
	test('reads the skills and agents of the tool uses', () => {
		expect.assertions(1);

		const tools = [
			{ name: 'Skill', input: { skill: 'probe:hello', args: 'Basti' } },
			{ name: 'Agent', input: { subagent_type: 'probe:reviewer', prompt: 'Review.' } },
			{ name: 'Agent', input: { subagent_type: 'general-purpose' } },
			{ name: 'Read', input: { file_path: 'probe:hello' } },
			{ name: 'Skill', input: null },
		];

		expect(collectInvoked(tools, [])).toStrictEqual([
			{ kind: 'skill', plugin: 'probe', name: 'hello' },
			{ kind: 'agent', plugin: 'probe', name: 'reviewer' },
			{ kind: 'agent', name: 'general-purpose' },
		]);
	});

	test('reads a plugin only from a slash command that a plugin provides', () => {
		expect.assertions(1);

		const expansions = [
			{ command_name: 'probe:hello', command_source: 'plugin' },
			{ command_name: 'compact' },
		];

		expect(collectInvoked([], expansions)).toStrictEqual([
			{ kind: 'skill', plugin: 'probe', name: 'hello' },
			{ kind: 'skill', name: 'compact' },
		]);
	});
});
