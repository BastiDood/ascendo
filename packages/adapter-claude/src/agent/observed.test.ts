import type { ToolResultBlockParam } from '@anthropic-ai/sdk/resources';
import type { PluginScope, Unit } from '@ascendo/core/adapter';
import { describe, expect, test } from 'vitest';

import type { Listed } from './names.ts';
import { observedOf } from './observed.ts';

type Message = Parameters<typeof observedOf>[0]['messages'][number];

/** Claude Code lists a skill by its directory. It leaves out the `name` of its front matter. */
const init = {
	skills: ['probe:triage-v2'],
	agents: ['general-purpose', 'probe:code-reviewer'],
	slash_commands: ['compact', 'probe:triage-v2', 'probe:hello'],
} satisfies Listed;

const messages = messagesWith('Agent');

const PROBE = {
	name: 'probe',
	scope: {
		units: [
			unit('skills/triage.v2/SKILL.md', ['probe:triage-v2', 'probe:triage-issues']),
			unit('agents/reviewer.md', ['probe:code-reviewer']),
			unit('commands/hello.md', ['probe:hello']),
		],
		executes: false,
		roots: [],
	} satisfies PluginScope,
};

function unit(anchor: string, names: string[]) {
	return {
		anchor,
		names,
		members: [{ path: anchor, part: 'body' }],
		includes: [],
		executes: false,
	} satisfies Unit;
}

const OTHER = { name: 'other', scope: { units: [], executes: false, roots: [] } };

describe(observedOf, () => {
	test('reads the tool uses and the tool results of every thread', () => {
		expect.assertions(1);

		const { observed } = observedOf({ messages, expansions: [], init }, [PROBE]);
		expect(observed).toStrictEqual({
			units: ['probe:skills/triage.v2/SKILL.md', 'probe:agents/reviewer.md'],
			whole: [],
			calls: [
				'Skill {"skill":"probe:triage-issues"}',
				'Agent {"subagent_type":"probe:code-reviewer","prompt":"Say hi."}',
				'Read {"file_path":"README.md"}',
			],
			outputs: ['Launching skill: probe:triage-issues', '# Probe', 'REVIEWED.'],
			opaque: false,
		});
	});

	test('resolves each invoked skill and agent to its unit', () => {
		expect.assertions(1);

		const { invoked } = observedOf({ messages, expansions: [], init }, [PROBE]);
		expect(invoked).toStrictEqual([
			{
				kind: 'skill',
				plugin: 'probe',
				name: 'triage-issues',
				unit: 'probe:skills/triage.v2/SKILL.md',
			},
			{
				kind: 'agent',
				plugin: 'probe',
				name: 'code-reviewer',
				unit: 'probe:agents/reviewer.md',
			},
		]);
	});

	test('resolves the agent of `Task`, an alias of `Agent`', () => {
		expect.assertions(1);

		const { observed } = observedOf({ messages: messagesWith('Task'), expansions: [], init }, [
			PROBE,
		]);
		expect(observed.units).toContain('probe:agents/reviewer.md');
	});

	test.for(['Monitor', 'CronCreate'])('is opaque after a tool use of `%s`', tool => {
		expect.assertions(1);

		const { observed } = observedOf({ messages: messagesWith(tool), expansions: [], init }, [
			PROBE,
		]);
		expect(observed.opaque).toBe(true);
	});

	test('resolves each slash command that Claude Code expanded', () => {
		expect.assertions(1);

		const expansions = [
			{ command_name: 'probe:hello', command_source: 'plugin' },
			{ command_name: 'compact' },
		];
		expect(observedOf({ messages: [], expansions, init }, [PROBE])).toStrictEqual({
			invoked: [
				{ kind: 'skill', plugin: 'probe', name: 'hello', unit: 'probe:commands/hello.md' },
				{ kind: 'skill', name: 'compact' },
			],
			observed: {
				units: ['probe:commands/hello.md'],
				whole: [],
				calls: [],
				outputs: [],
				opaque: false,
			},
		});
	});

	test('observes every loaded plugin whole after an unknown name', () => {
		expect.assertions(2);

		const expansions = [{ command_name: 'probe:missing', command_source: 'plugin' }];
		const { invoked, observed } = observedOf({ messages: [], expansions, init }, [
			PROBE,
			OTHER,
		]);
		expect(invoked).toStrictEqual([{ kind: 'skill', plugin: 'probe', name: 'missing' }]);
		expect(observed.whole).toStrictEqual(['probe', 'other']);
	});
});

/**
 * A session that runs the skill `probe:triage-issues` and then the agent `probe:code-reviewer`
 * through `tool`, whose subagent reads a file. The subagent's messages come in the same stream.
 */
function messagesWith(tool: string) {
	return [
		toolUse('Skill', { skill: 'probe:triage-issues' }),
		toolResult('Launching skill: probe:triage-issues'),
		toolUse(tool, { subagent_type: 'probe:code-reviewer', prompt: 'Say hi.' }),
		toolUse('Read', { file_path: 'README.md' }),
		toolResult([{ type: 'text', text: '# Probe' }]),
		toolResult([{ type: 'text', text: 'REVIEWED.' }]),
	];
}

function toolUse(name: string, input: Record<string, string>) {
	return {
		type: 'assistant',
		message: { content: [{ type: 'tool_use', id: name, name, input }] },
	} satisfies Message;
}

function toolResult(content: NonNullable<ToolResultBlockParam['content']>) {
	return {
		type: 'user',
		message: { content: [{ type: 'tool_result', tool_use_id: 'tool', content }] },
	} satisfies Message;
}
