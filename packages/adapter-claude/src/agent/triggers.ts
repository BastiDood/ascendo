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
export function collectInvoked(tools: Iterable<InvokedTool>, expansions: Iterable<Expansion>) {
	const invoked: Invoked[] = [];
	for (const { name, input } of tools) {
		const found = invokedByTool(name, input);
		if (typeof found !== 'undefined') invoked.push(found);
	}

	for (const { command_name: command, command_source: source } of expansions) {
		invoked.push(
			source === 'plugin' ? partsOf('skill', command) : { kind: 'skill', name: command },
		);
	}

	return invoked;
}

/** Subagents can invoke skills too, so the tool uses of every thread count. */
function invokedTools(messages: Iterable<SDKMessage>) {
	const tools: InvokedTool[] = [];
	for (const message of messages) {
		if (message.type !== 'assistant') continue;

		for (const block of message.message.content) {
			if (block.type === 'tool_use') tools.push(block);
		}
	}

	return tools;
}

function invokedByTool(tool: string, input: unknown) {
	if (typeof input !== 'object' || input === null) return;

	switch (tool) {
		case 'Skill':
			if ('skill' in input && typeof input.skill === 'string') {
				return partsOf('skill', input.skill);
			}
			break;
		case 'Agent':
			if ('subagent_type' in input && typeof input.subagent_type === 'string') {
				return partsOf('agent', input.subagent_type);
			}
			break;
		default:
			break;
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
