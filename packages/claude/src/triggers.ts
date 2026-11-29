import { resolve } from 'node:path';

import type {
	SDKMessage,
	SDKSystemMessage,
	UserPromptExpansionHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import { compareCodeUnits } from '@ascendo/core/adapter';

export type Expansion = Pick<UserPromptExpansionHookInput, 'command_name' | 'command_source'>;

export interface InvokedTool {
	readonly name: string;
	readonly input: unknown;
}

export interface LoadedPlugin {
	readonly name: string;
	readonly path: string;
}

export interface ObservedSession {
	readonly init: SDKSystemMessage | undefined;
	readonly messages: readonly SDKMessage[];
	readonly expansions: readonly Expansion[];
}

/** A session that never started loaded no plugin, so nothing of a plugin fired. */
export function triggersOf(
	{ init, messages, expansions }: ObservedSession,
	plugins: readonly string[],
) {
	if (typeof init === 'undefined') return [];

	const names = plugins.flatMap(plugin => {
		const name = pluginNameOf(init.plugins, plugin);
		return typeof name === 'undefined' ? [] : [name];
	});
	return detectTriggers(invokedTools(messages), expansions, names);
}

export function pluginNameOf(plugins: readonly LoadedPlugin[], plugin: string) {
	const path = resolve(plugin);
	const match = plugins.find(({ path: entry }) => resolve(entry) === path);
	return match?.name;
}

/**
 * Each skill that the session ran, once per run: a `Skill` tool use on any thread, or a slash command
 * that the harness expanded, which runs the skill without a `Skill` tool use.
 */
export function skillsOf({
	messages,
	expansions,
}: Pick<ObservedSession, 'messages' | 'expansions'>) {
	return collectSkills(invokedTools(messages), expansions);
}

export function collectSkills(tools: readonly InvokedTool[], expansions: readonly Expansion[]) {
	const fromTools = tools.flatMap(({ name, input }) =>
		name === 'Skill' ? invokedName(name, input) : [],
	);

	return [...fromTools, ...expansions.map(({ command_name: command }) => command)];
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

export function detectTriggers(
	tools: readonly InvokedTool[],
	expansions: readonly Expansion[],
	plugins: readonly string[],
) {
	const prefixes = plugins.map(plugin => `${plugin}:`);
	const fromTools = tools.flatMap(({ name, input }) => invokedName(name, input));
	const fromExpansions = expansions.flatMap(({ command_name: command, command_source: source }) =>
		source === 'plugin' ? [command] : [],
	);

	const names = new Set(
		[...fromTools, ...fromExpansions].filter(name =>
			prefixes.some(prefix => name.startsWith(prefix)),
		),
	);
	return names.values().toArray().sort(compareCodeUnits);
}

function invokedName(tool: string, input: unknown) {
	if (typeof input !== 'object' || input === null) return [];

	switch (tool) {
		case 'Skill':
			return 'skill' in input && typeof input.skill === 'string' ? [input.skill] : [];
		case 'Agent':
			return 'subagent_type' in input && typeof input.subagent_type === 'string'
				? [input.subagent_type]
				: [];
		default:
			return [];
	}
}
