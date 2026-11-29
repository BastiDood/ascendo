import { describe, expect, test } from 'vitest';

import { collectSkills, detectTriggers, pluginNameOf } from './triggers.ts';

describe(detectTriggers, () => {
	test('collects the skills and agents of the plugin', () => {
		expect.assertions(1);

		const tools = [
			{ name: 'Skill', input: { skill: 'probe:hello', args: 'Basti' } },
			{ name: 'Agent', input: { subagent_type: 'probe:reviewer', prompt: 'Review.' } },
			{ name: 'Skill', input: { skill: 'other:hello' } },
			{ name: 'Read', input: { file_path: 'probe:hello' } },
			{ name: 'Skill', input: null },
		];

		expect(detectTriggers(tools, [], ['probe'])).toStrictEqual([
			'probe:hello',
			'probe:reviewer',
		]);
	});

	test('collects slash commands that the plugin provides', () => {
		expect.assertions(1);

		const expansions = [
			{ command_name: 'probe:hello', command_source: 'plugin' },
			{ command_name: 'compact' },
		];

		expect(detectTriggers([], expansions, ['probe'])).toStrictEqual(['probe:hello']);
	});

	test('counts each name once', () => {
		expect.assertions(1);

		const tools = [{ name: 'Skill', input: { skill: 'probe:hello' } }];
		const expansions = [{ command_name: 'probe:hello', command_source: 'plugin' }];

		expect(detectTriggers(tools, expansions, ['probe'])).toStrictEqual(['probe:hello']);
	});
});

describe(pluginNameOf, () => {
	test('finds the plugin by its path', () => {
		expect.assertions(2);

		const plugins = [
			{ name: 'builtin', path: 'builtin' },
			{ name: 'probe', path: '/plugins/probe' },
		];

		expect(pluginNameOf(plugins, '/plugins/probe')).toBe('probe');
		expect(pluginNameOf(plugins, '/plugins/other')).toBeUndefined();
	});
});

describe(collectSkills, () => {
	test('lists every run of a skill, by tool use or by slash command', () => {
		expect.assertions(1);

		const tools = [
			{ name: 'Skill', input: { skill: 'probe:hello' } },
			{ name: 'Agent', input: { subagent_type: 'probe:reviewer' } },
			{ name: 'Skill', input: { skill: 'probe:hello' } },
		];
		const expansions = [{ command_name: 'probe:hello', command_source: 'plugin' }];

		expect(collectSkills(tools, expansions)).toStrictEqual([
			'probe:hello',
			'probe:hello',
			'probe:hello',
		]);
	});
});
