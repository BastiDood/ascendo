import type { ToolResultBlockParam } from '@anthropic-ai/sdk/resources';
import type { PluginScope, Unit, UnitKind } from '@ascendo/core/adapter';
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
			unit('skills/triage.v2/SKILL.md', 'skill', ['triage-v2', 'triage-issues']),
			unit('agents/reviewer.md', 'agent', ['code-reviewer']),
			unit('commands/hello.md', 'skill', ['hello']),
		],
		executes: false,
		roots: [],
	} satisfies PluginScope,
};

function unit(anchor: string, kind: UnitKind, names: string[]) {
	return {
		anchor,
		kind,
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

		const expansions = [{ command_name: 'probe:hello' }, { command_name: 'compact' }];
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

		const expansions = [{ command_name: 'probe:missing' }];
		const { invoked, observed } = observedOf({ messages: [], expansions, init }, [
			PROBE,
			OTHER,
		]);
		expect(invoked).toStrictEqual([{ kind: 'skill', name: 'probe:missing' }]);
		expect(observed.whole).toStrictEqual(['probe', 'other']);
	});

	test('records no run of a rejected call whose name leads to no unit', () => {
		expect.assertions(1);

		const session = [
			toolUse('Skill', { skill: 'triage' }, 'guess'),
			rejection('guess', 'Unknown skill: triage.'),
			toolUse('Skill', { skill: 'probe:triage-issues' }, 'retry'),
		];
		const { invoked } = observedOf({ messages: session, expansions: [], init }, [PROBE]);
		expect(invoked).toStrictEqual([
			{
				kind: 'skill',
				plugin: 'probe',
				name: 'triage-issues',
				unit: 'probe:skills/triage.v2/SKILL.md',
			},
		]);
	});

	test('records the run of a unit whose call threw', () => {
		expect.assertions(1);

		const session = [
			toolUse('Agent', { subagent_type: 'probe:code-reviewer' }, 'review'),
			rejection('review', 'Error calling tool: aborted'),
		];
		const { invoked } = observedOf({ messages: session, expansions: [], init }, [PROBE]);
		expect(invoked).toStrictEqual([
			{
				kind: 'agent',
				plugin: 'probe',
				name: 'code-reviewer',
				unit: 'probe:agents/reviewer.md',
			},
		]);
	});
});

/**
 * A session that runs the skill `probe:triage-issues` and then the agent `probe:code-reviewer`
 * through `tool`, whose subagent reads a file. The subagent's messages come in the same stream.
 */
function messagesWith(tool: string) {
	return [
		toolUse('Skill', { skill: 'probe:triage-issues' }, 'skill'),
		toolResult('Launching skill: probe:triage-issues'),
		toolUse(tool, { subagent_type: 'probe:code-reviewer', prompt: 'Say hi.' }, 'agent'),
		toolUse('Read', { file_path: 'README.md' }, 'read'),
		toolResult([{ type: 'text', text: '# Probe' }]),
		toolResult([{ type: 'text', text: 'REVIEWED.' }]),
	];
}

function toolUse(name: string, input: Record<string, string>, id: string) {
	return {
		type: 'assistant',
		message: { content: [{ type: 'tool_use', id, name, input }] },
	} satisfies Message;
}

/** The error result that Claude Code gives a call that it rejects or that throws. */
function rejection(id: string, text: string) {
	return {
		type: 'user',
		message: {
			content: [
				{
					type: 'tool_result',
					tool_use_id: id,
					content: `<tool_use_error>${text}</tool_use_error>`,
					is_error: true,
				},
			],
		},
	} satisfies Message;
}

function toolResult(content: NonNullable<ToolResultBlockParam['content']>) {
	return {
		type: 'user',
		message: { content: [{ type: 'tool_result', tool_use_id: 'tool', content }] },
	} satisfies Message;
}
