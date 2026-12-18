import type {
	SDKAssistantMessage,
	SDKMessage,
	SDKUserMessage,
	UserPromptExpansionHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import type { ToolResultBlockParam } from '@anthropic-ai/sdk/resources';
import type { AgentPlugin, ExcerptId, Invoked, SessionReads } from '@ascendo/core/adapter';

import { nameCallByTool } from '#inputs.ts';
import { agentsByDispatch, threadOf } from '#threads.ts';

import { resolverOf, type Listed } from './names.ts';

interface Expansion extends Pick<UserPromptExpansionHookInput, 'command_name'> {
	readonly session_id?: string;
	readonly agent_id?: string;
}

/** A skill or an agent that the session named and whether Claude Code accepted the call. */
interface NameCall extends Pick<Invoked, 'kind' | 'name' | 'threadId'> {
	readonly accepted: boolean;
}

/** A message of a thread with only the fields that the observation reads. */
type ThreadMessage = AssistantTurn | UserTurn | OtherMessage;

interface AssistantTurn {
	readonly parent_tool_use_id?: string | null;
	readonly agent_id?: string;
	readonly session_id?: string;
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
	/** The prompt that the session sends. Claude Code attaches each file that an `@` names in it without a tool call. */
	readonly prompt: string;
	/** The messages of every thread, subagents included. */
	readonly messages: readonly ThreadMessage[];
	readonly expansions: readonly Expansion[];
	readonly init: Listed | undefined;
}

/**
 * Each skill and agent that the session ran and what it read of the loaded plugins. A `Skill` or an
 * `Agent` tool use and a slash command name a skill, an agent, or a command, which `resolverOf`
 * resolves. An unknown name observes every loaded plugin whole. A call is the tool name and its
 * input as JSON. The prompt is a call too.
 *
 * Claude Code answers a call that it rejects or that throws with an error result. Such a call is no
 * run when its name leads to no excerpt. Its name still observes every loaded plugin whole. A call can
 * throw after its subagent has run.
 *
 * An output is the text of every tool result, verbatim. A list of the tools that print paths would
 * miss the tools that it leaves out, such as the report of a subagent that ran in the foreground or
 * of a forked skill. Scanning any other result only costs precision.
 *
 * A session that uses a tool whose work can reach the model outside the message stream is opaque.
 */
export function observedOf(
	{ prompt, messages, expansions, init }: ObservedSession,
	plugins: readonly Pick<AgentPlugin, 'name' | 'scope'>[],
) {
	const calls = [
		prompt,
		...toolUsesOf(messages).map(({ name, input }) => `${name} ${JSON.stringify(input)}`),
	];
	const opaque = toolUsesOf(messages).some(({ name }) => isUnseen(name));
	const outputs = toolResultsOf(messages)
		.flatMap(({ content }) => textsOf(content))
		.toArray();

	const rejected = new Set(
		toolResultsOf(messages)
			.filter(({ is_error }) => is_error === true)
			.map(({ tool_use_id }) => tool_use_id),
	);
	const resolve = resolverOf(plugins, init);
	const invoked: Invoked[] = [];
	const excerpts = new Set<ExcerptId>();
	let unknown = false;
	for (const { kind, name, accepted, ...origin } of nameCallsOf(messages, expansions, rejected)) {
		const resolution = resolve(kind, name);
		switch (resolution.type) {
			case 'excerpt': {
				const { plugin, name: own, excerpt } = resolution;
				excerpts.add(excerpt);
				invoked.push({ ...origin, kind, plugin, name: own, excerpt });
				break;
			}
			case 'harness':
				if (accepted) invoked.push({ ...origin, kind, name });
				break;
			case 'unknown':
				unknown = true;
				if (accepted) invoked.push({ ...origin, kind, name });
				break;
		}
	}

	const observed = {
		excerpts: [...excerpts],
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
	if (typeof content === 'undefined') return;
	for (const block of content) {
		if (block.type === 'text') yield block.text;
	}
}

/**
 * Each skill and agent that the session named with its name as the session gave it. A slash command
 * runs its skill without a `Skill` tool use.
 */
function* nameCallsOf(
	messages: readonly ThreadMessage[],
	expansions: Iterable<Expansion>,
	rejected: ReadonlySet<string>,
) {
	const agents = agentsByDispatch(messages);
	for (const { id, name, input, message } of toolUsesOf(messages)) {
		const nameCall = nameCallByTool(name, input);
		if (typeof nameCall !== 'undefined') {
			const threadId = threadOf(message, agents, message.session_id);
			const call = { ...nameCall, accepted: !rejected.has(id) };
			yield typeof threadId === 'undefined' ? call : { ...call, threadId };
		}
	}

	for (const { command_name: name, agent_id: agent, session_id: session } of expansions) {
		const threadId = agent ?? session;
		const run = { kind: 'skill', name, accepted: true } satisfies NameCall;
		yield typeof threadId === 'undefined' ? run : { ...run, threadId };
	}
}

/** The tool uses of every thread. */
function* toolUsesOf(messages: Iterable<ThreadMessage>) {
	for (const message of messages) {
		if (message.type !== 'assistant') continue;
		for (const block of message.message.content) {
			if (block.type === 'tool_use') {
				yield { ...block, message };
			}
		}
	}
}
