import type {
	SDKAssistantMessage,
	SDKMessage,
	SDKUserMessage,
	UserPromptExpansionHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import type { ToolResultBlockParam } from '@anthropic-ai/sdk/resources';
import type { AgentPlugin, Invoked, SessionReads, UnitId } from '@ascendo/core/adapter';

import { resolverOf, type Listed } from './names.ts';

type Expansion = Pick<UserPromptExpansionHookInput, 'command_name' | 'command_source'>;

/** A message of a thread, with only the fields that the observation reads. */
type ThreadMessage = AssistantTurn | UserTurn | OtherMessage;

interface AssistantTurn {
	readonly type: 'assistant';
	readonly message: Pick<SDKAssistantMessage['message'], 'content'>;
}

interface UserTurn {
	readonly type: 'user';
	readonly message: Pick<SDKUserMessage['message'], 'content'>;
}

interface OtherMessage {
	readonly type: Exclude<SDKMessage['type'], 'assistant' | 'user'>;
}

interface ObservedSession {
	/** The messages of every thread, subagents included. */
	readonly messages: readonly ThreadMessage[];
	readonly expansions: readonly Expansion[];
	readonly init: Listed | undefined;
}

/**
 * Each skill and agent that the session ran, and what it read of the loaded plugins. A `Skill` or an
 * `Agent` tool use and a slash command name a skill, an agent, or a command, which `resolverOf`
 * resolves. An unknown name observes every loaded plugin whole. A call is the tool name and its
 * input as JSON.
 *
 * An output is the text of every tool result, verbatim. A list of the tools that print paths would
 * miss the tools that it leaves out, such as the report of a subagent that ran in the foreground or
 * of a forked skill, while scanning any other result only costs precision.
 *
 * A session that uses a tool whose work can reach the model outside the message stream is opaque.
 */
export function observedOf(
	{ messages, expansions, init }: ObservedSession,
	plugins: readonly Pick<AgentPlugin, 'name' | 'model'>[],
) {
	const calls = toolUsesOf(messages)
		.map(({ name, input }) => `${name} ${JSON.stringify(input)}`)
		.toArray();
	const opaque = toolUsesOf(messages).some(({ name }) => isUnseen(name));
	const outputs = toolResultsOf(messages)
		.flatMap(({ content }) => textsOf(content))
		.toArray();

	const resolve = resolverOf(plugins, init);
	const invoked: Invoked[] = [];
	const units = new Set<UnitId>();
	let unknown = false;
	for (const { run, name } of invocationsOf(messages, expansions)) {
		const resolution = resolve(name);
		switch (resolution.type) {
			case 'unit':
				units.add(resolution.unit);
				invoked.push({ ...run, unit: resolution.unit });
				break;
			case 'harness':
				invoked.push(run);
				break;
			case 'unknown':
				unknown = true;
				invoked.push(run);
				break;
		}
	}

	const observed = {
		units: [...units],
		whole: unknown ? plugins.map(({ name }) => name) : [],
		calls,
		outputs,
		opaque,
	} satisfies SessionReads;
	return { invoked, observed };
}

/** The tools whose work can reach the model outside the message stream, such as a notification or a scheduled turn. */
function isUnseen(tool: string) {
	switch (tool) {
		case 'Monitor':
		case 'Workflow':
		case 'RunWorkflow':
		case 'CronCreate':
		case 'ScheduleWakeup':
		case 'RemoteTrigger':
			return true;
		default:
			return false;
	}
}

/** The tool results of every thread. */
function* toolResultsOf(messages: Iterable<ThreadMessage>) {
	for (const message of messages) {
		if (message.type !== 'user' || typeof message.message.content === 'string') continue;
		for (const block of message.message.content) {
			if (block.type === 'tool_result') yield block;
		}
	}
}

/** The text of a tool result: the text itself, or each text block of its content. */
function* textsOf(content: ToolResultBlockParam['content']) {
	if (typeof content === 'string') {
		yield content;
		return;
	}
	for (const block of content ?? []) {
		if (block.type === 'text') yield block.text;
	}
}

/**
 * Each skill and agent that the session ran, with its name as the session gave it. A slash command
 * runs its skill without a `Skill` tool use, and only a plugin command names a plugin.
 */
function* invocationsOf(messages: Iterable<ThreadMessage>, expansions: Iterable<Expansion>) {
	for (const { name, input } of toolUsesOf(messages)) {
		const invocation = invocationByTool(name, input);
		if (typeof invocation !== 'undefined') yield invocation;
	}

	for (const { command_name: name, command_source: source } of expansions) {
		const run =
			source === 'plugin'
				? partsOf('skill', name)
				: ({ kind: 'skill', name } satisfies Invoked);
		yield { run, name };
	}
}

/** The tool uses of every thread. */
function* toolUsesOf(messages: Iterable<ThreadMessage>) {
	for (const message of messages) {
		if (message.type !== 'assistant') continue;
		for (const block of message.message.content) {
			if (block.type === 'tool_use') yield block;
		}
	}
}

/** `Task` is an alias of `Agent`. */
function invocationByTool(tool: string, input: unknown) {
	if (typeof input !== 'object' || input === null) return;

	switch (tool) {
		case 'Skill':
			if ('skill' in input && typeof input.skill === 'string') {
				return { run: partsOf('skill', input.skill), name: input.skill };
			}
			break;
		case 'Agent':
		case 'Task':
			if ('subagent_type' in input && typeof input.subagent_type === 'string') {
				return { run: partsOf('agent', input.subagent_type), name: input.subagent_type };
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
