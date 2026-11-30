import type { SDKMessage, UserPromptExpansionHookInput } from '@anthropic-ai/claude-agent-sdk';
import type { Invoked } from '@ascendo/core/adapter';

export type Expansion = Pick<UserPromptExpansionHookInput, 'command_name' | 'command_source'>;

export interface InvokedTool {
	readonly name: string;
	readonly input: unknown;
}

export interface ObservedSession {
	readonly messages: readonly SDKMessage[];
	readonly expansions: readonly Expansion[];
}

/** Each skill and agent that the session ran: from the tool uses of every thread, and from each slash command that Claude Code expanded. */
export function invokedOf({ messages, expansions }: ObservedSession) {
	return collectInvoked(invokedTools(messages), expansions);
}

/**
 * A `Skill` or an `Agent` tool use names its skill or agent as `<plugin>:<name>` or as a bare name.
 * A slash command runs its skill without a `Skill` tool use, and only a plugin command names a plugin.
 */
export function collectInvoked(tools: readonly InvokedTool[], expansions: readonly Expansion[]) {
	const fromTools = tools.flatMap(({ name, input }) => invokedByTool(name, input));
	const fromExpansions = expansions.map(({ command_name: command, command_source: source }) =>
		source === 'plugin'
			? partsOf('skill', command)
			: ({ kind: 'skill', name: command } satisfies Invoked),
	);
	return [...fromTools, ...fromExpansions];
}

/** Subagents can invoke skills too, so the tool uses of every thread count. */
function invokedTools(messages: readonly SDKMessage[]) {
	return messages.flatMap(message =>
		message.type === 'assistant'
			? message.message.content.flatMap(block =>
					block.type === 'tool_use' ? [{ name: block.name, input: block.input }] : [],
				)
			: [],
	);
}

function invokedByTool(tool: string, input: unknown) {
	if (typeof input !== 'object' || input === null) return [];

	switch (tool) {
		case 'Skill':
			return 'skill' in input && typeof input.skill === 'string'
				? [partsOf('skill', input.skill)]
				: [];
		case 'Agent':
			return 'subagent_type' in input && typeof input.subagent_type === 'string'
				? [partsOf('agent', input.subagent_type)]
				: [];
		default:
			return [];
	}
}

/** Claude Code names the skill or agent of a plugin `<plugin>:<name>`. */
function partsOf(kind: Invoked['kind'], text: string) {
	const separator = text.indexOf(':');
	return separator === -1
		? ({ kind, name: text } satisfies Invoked)
		: ({
				kind,
				plugin: text.slice(0, separator),
				name: text.slice(separator + 1),
			} satisfies Invoked);
}
