import { describe, expect, test } from 'vitest';

import { claude } from './index.ts';
import { sessionSettings } from './session/index.ts';
import { agentOptions, checkTools } from './settings.ts';

describe('built-ins of Claude Code', () => {
	test('allows online access at the Suite or Case level', () => {
		expect.assertions(4);
		const harness = claude({ model: 'm', allowedDomains: null });
		expect(sessionSettings(harness, {})).toMatchObject({ allowedDomains: null });
		expect(sessionSettings(harness, { allowedDomains: [] })).toMatchObject({
			allowedDomains: [],
		});
		const offline = claude({ model: 'm' });
		expect(sessionSettings(offline, { allowedDomains: null })).toMatchObject({
			allowedDomains: null,
		});
		expect(() => harness.voting.overrides.parse({ allowedDomains: null })).toThrow(
			'allowedDomains',
		);
	});

	test('replaces shell hosts independently of Votes', () => {
		expect.assertions(6);
		const harness = claude({ model: 'm', allowedDomains: ['registry.npmjs.org'] });
		const { allowedDomains: inherited } = sessionSettings(harness, {});
		const { allowedDomains: replaced } = sessionSettings(
			harness,
			harness.overrides.parse({ allowedDomains: ['EXAMPLE.ORG'] }),
		);
		const { allowedDomains: offline } = sessionSettings(harness, { allowedDomains: [] });
		expect(inherited).toStrictEqual(['registry.npmjs.org']);
		expect(replaced).toStrictEqual(['example.org']);
		expect(offline).toStrictEqual([]);
		expect(harness.voting.settings).toStrictEqual({ model: 'm' });
		expect(() => harness.voting.overrides.parse({ allowedDomains: [] })).toThrow(
			'allowedDomains',
		);
		expect(() => harness.overrides.parse({ allowedDomains: ['https://example.org'] })).toThrow(
			'allowedDomains',
		);
	});

	test('replaces the exclusions of the harness without pre-approving a call', () => {
		expect.assertions(4);

		const harness = claude({ model: 'sonnet', tools: { except: ['WebSearch', 'WebFetch'] } });
		const tools = ['Skill', 'Read', 'WebSearch'];
		expect(
			agentOptions(sessionSettings(harness, harness.overrides.parse({ tools }))),
		).toStrictEqual({
			model: 'sonnet',
			tools,
		});
		expect(agentOptions(sessionSettings(harness, {}))).toStrictEqual({
			model: 'sonnet',
			disallowedTools: ['WebSearch', 'WebFetch'],
		});
		expect(harness.voting.settings).toStrictEqual({ model: 'sonnet' });
		expect(() => harness.voting.overrides.parse({ tools })).toThrow('tools');
	});

	test('distinguishes no built-ins from the default set', () => {
		expect.assertions(3);

		const harness = claude({ model: 'sonnet', tools: ['WebSearch'] });
		expect(agentOptions(sessionSettings(harness, { tools: [] }))).toStrictEqual({
			model: 'sonnet',
			tools: [],
		});
		expect(agentOptions(sessionSettings(harness, { tools: 'default' }))).toStrictEqual({
			model: 'sonnet',
		});
		expect(agentOptions({ model: 'sonnet' })).toStrictEqual({ model: 'sonnet' });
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
});
