import { describe, expect, test } from 'vitest';

import { claude } from './index.ts';
import { agentOptions, checkTools } from './settings.ts';

describe(claude, () => {
	test('supplies independent Agent and Vote defaults without options', () => {
		expect.assertions(3);
		const { settings, voting } = claude();
		expect(settings).toStrictEqual({ model: 'claude-sonnet-5-6', effort: 'medium' });
		expect(voting.settings).toStrictEqual({ model: 'claude-haiku-5-5', effort: 'low' });
		expect(voting.defaults).toStrictEqual({ model: 'claude-haiku-5-5', effort: 'low' });
	});

	test('applies explicit options to the Agent and selected Judge', () => {
		expect.assertions(3);
		const options = { model: 'opus', effort: 'high', maxTurns: 7 } as const;
		const { settings, voting } = claude({
			...options,
			tools: [],
			allowedDomains: null,
			experimentalEnvScrubbing: true,
		});
		expect(settings).toStrictEqual({ ...options, tools: [], allowedDomains: null });
		expect(voting.settings).toStrictEqual(options);
		expect(voting.defaults).toStrictEqual({ model: 'claude-haiku-5-5', effort: 'low' });
	});

	test('reserves `experimentalEnvScrubbing` for the Harness', () => {
		expect.assertions(2);
		const harness = claude({ experimentalEnvScrubbing: true });
		const override = { experimentalEnvScrubbing: false };
		expect(() => harness.overrides.parse(override)).toThrow('experimentalEnvScrubbing');
		expect(() => harness.voting.overrides.parse(override)).toThrow('experimentalEnvScrubbing');
	});

	test('normalizes shell hosts for the Agent only', () => {
		expect.assertions(3);
		const harness = claude({ allowedDomains: ['EXAMPLE.ORG', 'a.example.org', 'example.org'] });
		expect(harness.settings.allowedDomains).toStrictEqual(['a.example.org', 'example.org']);
		expect(() => harness.voting.overrides.parse({ allowedDomains: [] })).toThrow(
			'allowedDomains',
		);
		expect(() => harness.overrides.parse({ allowedDomains: ['https://example.org'] })).toThrow(
			'allowedDomains',
		);
	});

	test('selects or excludes built-ins without pre-approving a call', () => {
		expect.assertions(4);

		const harness = claude({ model: 'sonnet', tools: { except: ['WebSearch', 'WebFetch'] } });
		const tools = ['Skill', 'Read', 'WebSearch'] as const;
		expect(
			agentOptions({ model: 'sonnet', effort: 'medium', tools: [...tools] }),
		).toStrictEqual({
			model: 'sonnet',
			effort: 'medium',
			tools,
		});
		expect(agentOptions(harness.settings)).toStrictEqual({
			model: 'sonnet',
			effort: 'medium',
			disallowedTools: ['WebSearch', 'WebFetch'],
		});
		expect(harness.voting.settings).toStrictEqual({ model: 'sonnet', effort: 'low' });
		expect(() => harness.voting.overrides.parse({ tools })).toThrow('tools');
	});

	test('distinguishes no built-ins from the default set', () => {
		expect.assertions(3);

		const settings = { model: 'sonnet', effort: 'medium' } as const;
		expect(agentOptions({ ...settings, tools: [] })).toStrictEqual({ ...settings, tools: [] });
		expect(agentOptions({ ...settings, tools: 'default' })).toStrictEqual(settings);
		expect(agentOptions(settings)).toStrictEqual(settings);
	});

	test('accepts only built-in names and no permission rules', () => {
		expect.assertions(4);

		const harness = claude({ model: 'sonnet' });
		expect(() => harness.overrides.parse({ tools: ['mcp__docs__get'] })).toThrow('tools');
		expect(() => harness.overrides.parse({ tools: ['Websearch'] })).toThrow('tools');
		expect(() => harness.overrides.parse({ tools: { except: ['Bash(*)'] } })).toThrow('tools');
		expect(() => harness.overrides.parse({ allowedTools: ['Bash'] })).toThrow('allowedTools');
	});

	test('checks the actual selection separately from the fake servers', () => {
		expect.assertions(4);

		const available = ['Read', 'mcp__docs__get'];
		expect(() => checkTools({ tools: ['Read'] }, available)).not.toThrow();
		expect(() => checkTools({ tools: ['WebSearch'] }, available)).toThrow('WebSearch');
		expect(() => checkTools({ tools: [] }, available)).toThrow('Read');
		expect(() => checkTools({ disallowedTools: ['Read'] }, available)).toThrow('Read');
	});

	test('matches `Task` and `Agent` without changing the names in diagnostics', () => {
		expect.assertions(5);
		const available = ['Task', 'mcp__docs__get'];
		expect(() => checkTools({ tools: ['Agent'] }, available)).not.toThrow();
		expect(() => checkTools({ disallowedTools: ['Agent'] }, available)).toThrow(
			'excluded tool `Agent`',
		);
		expect(() => checkTools({ tools: [] }, available)).toThrow('unlisted tool `Task`');
		expect(() => checkTools({ tools: ['Agent'] }, ['TaskOutput'])).toThrow(
			'requested tool `Agent`',
		);
		expect(() => checkTools({ tools: ['Agent'] }, [...available, 'Read'])).toThrow(
			'unlisted tool `Read`',
		);
	});
});
