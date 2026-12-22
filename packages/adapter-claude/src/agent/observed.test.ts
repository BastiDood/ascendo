import type { ToolResultBlockParam } from '@anthropic-ai/sdk/resources';
import type { Excerpt, Activation, PluginScope } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import type { Listed } from './names.ts';
import { observedOf, type ThreadMessage } from './observed.ts';

/** Claude Code lists a skill by its directory. It leaves out the `name` of its front matter. */
const init = {
	skills: ['probe:triage-v2'],
	agents: ['general-purpose', 'probe:code-reviewer'],
	slash_commands: ['compact', 'probe:triage-v2', 'probe:hello'],
} satisfies Listed;

const messages = messagesWith('Agent');

const PROMPT = 'Triage the open issues.';

const PROBE = {
	name: 'probe',
	scope: {
		excerpts: [
			anchor('skills/triage.v2/SKILL.md', 'skill', ['triage-v2', 'triage-issues']),
			anchor('agents/reviewer.md', 'agent', ['code-reviewer']),
			anchor('commands/hello.md', 'skill', ['hello']),
		],
		executes: false,
		roots: [],
	} satisfies PluginScope,
};

function anchor(path: string, kind: Activation['kind'], names: string[]) {
	return {
		path,
		part: 'body',
		activation: { kind, names, includes: [], executes: false, surface: false },
	} satisfies Excerpt;
}

const OTHER = { name: 'other', scope: { excerpts: [], executes: false, roots: [] } };

describe(observedOf, () => {
	test('reads the tool uses and the tool results of every thread', () => {
		expect.assertions(1);

		const { observed } = observedOf(
			{ prompt: PROMPT, messages, expansions: [], init, started: [] },
			[PROBE],
		);
		expect(observed).toStrictEqual({
			excerpts: ['probe:body:skills/triage.v2/SKILL.md', 'probe:body:agents/reviewer.md'],
			whole: [],
			calls: [
				PROMPT,
				'Skill {"skill":"probe:triage-issues"}',
				'Agent {"subagent_type":"probe:code-reviewer","prompt":"Say hi."}',
				'Read {"file_path":"README.md"}',
			],
			outputs: ['Launching skill: probe:triage-issues', '# Probe', 'REVIEWED.'],
			opaque: false,
		});
	});

	test('resolves each invoked skill and agent to its excerpt', () => {
		expect.assertions(1);

		const { invoked } = observedOf(
			{ prompt: PROMPT, messages, expansions: [], init, started: [] },
			[PROBE],
		);
		expect(invoked).toStrictEqual([
			{
				kind: 'skill',
				plugin: 'probe',
				name: 'triage-issues',
				excerpt: 'probe:body:skills/triage.v2/SKILL.md',
			},
			{
				kind: 'agent',
				plugin: 'probe',
				name: 'code-reviewer',
				excerpt: 'probe:body:agents/reviewer.md',
			},
		]);
	});

	test('resolves the agent of `Task`, an alias of `Agent`', () => {
		expect.assertions(1);

		const { observed } = observedOf(
			{ prompt: PROMPT, messages: messagesWith('Task'), expansions: [], init, started: [] },
			[PROBE],
		);
		expect(observed.excerpts).toContain('probe:body:agents/reviewer.md');
	});

	test('resolves the agent that a workflow started', () => {
		expect.assertions(1);

		const started = [
			{ id: 'worker', type: 'probe:code-reviewer' },
			{ id: 'plain', type: 'workflow-subagent' },
		];
		const notice = { type: 'user', message: { content: 'The workflow finished.' } } as const;
		expect(
			observedOf({ prompt: PROMPT, messages: [notice], expansions: [], init, started }, [
				PROBE,
			]),
		).toStrictEqual({
			invoked: [
				{
					kind: 'agent',
					plugin: 'probe',
					name: 'code-reviewer',
					excerpt: 'probe:body:agents/reviewer.md',
					threadId: 'worker',
				},
			],
			observed: {
				excerpts: ['probe:body:agents/reviewer.md'],
				whole: [],
				calls: [PROMPT],
				outputs: ['The workflow finished.'],
				opaque: false,
			},
		});
	});

	test('resolves each slash command that Claude Code expanded', () => {
		expect.assertions(1);

		const expansions = [{ command_name: 'probe:hello' }, { command_name: 'compact' }];
		expect(
			observedOf({ prompt: PROMPT, messages: [], expansions, init, started: [] }, [PROBE]),
		).toStrictEqual({
			invoked: [
				{
					kind: 'skill',
					plugin: 'probe',
					name: 'hello',
					excerpt: 'probe:body:commands/hello.md',
				},
				{ kind: 'skill', name: 'compact' },
			],
			observed: {
				excerpts: ['probe:body:commands/hello.md'],
				whole: [],
				calls: [PROMPT],
				outputs: [],
				opaque: false,
			},
		});
	});

	test('observes every loaded plugin whole after an unknown name', () => {
		expect.assertions(2);

		const expansions = [{ command_name: 'probe:missing' }];
		const { invoked, observed } = observedOf(
			{ prompt: PROMPT, messages: [], expansions, init, started: [] },
			[PROBE, OTHER],
		);
		expect(invoked).toStrictEqual([{ kind: 'skill', name: 'probe:missing' }]);
		expect(observed.whole).toStrictEqual(['probe', 'other']);
	});

	test('records no run of a rejected call whose name leads to no excerpt', () => {
		expect.assertions(1);

		const session = [
			toolUse('Skill', { skill: 'triage' }, 'guess'),
			rejection('guess', 'Unknown skill: triage.'),
			toolUse('Skill', { skill: 'probe:triage-issues' }, 'retry'),
		];
		const { invoked } = observedOf(
			{ prompt: PROMPT, messages: session, expansions: [], init, started: [] },
			[PROBE],
		);
		expect(invoked).toStrictEqual([
			{
				kind: 'skill',
				plugin: 'probe',
				name: 'triage-issues',
				excerpt: 'probe:body:skills/triage.v2/SKILL.md',
			},
		]);
	});

	test('records the run of an excerpt whose call threw', () => {
		expect.assertions(1);

		const session = [
			toolUse('Agent', { subagent_type: 'probe:code-reviewer' }, 'review'),
			rejection('review', 'Error calling tool: aborted'),
		];
		const { invoked } = observedOf(
			{ prompt: PROMPT, messages: session, expansions: [], init, started: [] },
			[PROBE],
		);
		expect(invoked).toStrictEqual([
			{
				kind: 'agent',
				plugin: 'probe',
				name: 'code-reviewer',
				excerpt: 'probe:body:agents/reviewer.md',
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
	} satisfies ThreadMessage;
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
	} satisfies ThreadMessage;
}

function toolResult(content: NonNullable<ToolResultBlockParam['content']>) {
	return {
		type: 'user',
		message: { content: [{ type: 'tool_result', tool_use_id: 'tool', content }] },
	} satisfies ThreadMessage;
}
