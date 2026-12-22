import type {
	SDKAssistantMessage,
	SDKMessage,
	SDKUserMessage,
	UserPromptExpansionHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import type { ToolResultBlockParam } from '@anthropic-ai/sdk/resources';
import type { AgentPlugin, ExcerptId, Invoked, SessionReads } from '@ascendo/core/harness';

import { nameCallByTool } from '#inputs.ts';
import type { StartedAgent } from '#session/record.ts';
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
export type ThreadMessage = AssistantTurn | UserTurn | OtherMessage;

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
	readonly started: readonly Pick<StartedAgent, 'id' | 'type'>[];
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
 * The text that Claude Code sends to a thread is an output too, such as the notification of a monitor.
 * A scheduled turn never starts. The session ends with the answer to its only prompt.
 */
export function observedOf(
	{ prompt, messages, expansions, init, started }: ObservedSession,
	plugins: readonly Pick<AgentPlugin, 'name' | 'scope'>[],
) {
	const { calls, outputs, rejected } = readsOf(prompt, messages);
	const resolve = resolverOf(plugins, init);
	const invoked: Invoked[] = [];
	const excerpts = new Set<ExcerptId>();
	let unknown = false;
	const nameCalls = nameCallsOf(messages, { expansions, started }, rejected);
	for (const { kind, name, accepted, ...origin } of nameCalls) {
		const resolution = resolve(kind, name);
		switch (resolution.type) {
			case 'excerpt': {
				const { plugin, name, excerpt } = resolution;
				excerpts.add(excerpt);
				invoked.push({ ...origin, kind, plugin, name, excerpt });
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
		excerpts: excerpts.values().toArray(),
		whole: unknown ? plugins.map(({ name }) => name) : [],
		calls,
		outputs,
		opaque: false,
	} satisfies SessionReads;
	return { invoked, observed };
}

/** What every thread sent to its tools and what it got back. Also names each call that failed. */
function readsOf(prompt: string, messages: Iterable<ThreadMessage>) {
	const calls = [prompt];
	const outputs: string[] = [];
	const rejected = new Set<string>();
	for (const message of messages) {
		switch (message.type) {
			case 'assistant':
				for (const block of message.message.content) {
					if (block.type !== 'tool_use') continue;
					calls.push(`${block.name} ${JSON.stringify(block.input)}`);
				}
				break;
			case 'user': {
				const { content } = message.message;
				// Claude Code itself sent this text, such as a notification.
				if (typeof content === 'string') {
					outputs.push(content);
					break;
				}

				for (const block of content) {
					if (block.type !== 'tool_result') continue;
					if (block.is_error === true) rejected.add(block.tool_use_id);

					for (const text of textsOf(block.content)) outputs.push(text);
				}
				break;
			}
			case 'auth_status':
			case 'conversation_reset':
			case 'prompt_suggestion':
			case 'rate_limit_event':
			case 'result':
			case 'stream_event':
			case 'system':
			case 'tool_progress':
			case 'tool_use_summary':
				break;
		}
	}
	return { calls, outputs, rejected };
}

/** The text of a tool result: the text itself, or each text block of its content. */
function* textsOf(content: ToolResultBlockParam['content'] = []) {
	if (typeof content === 'string') {
		yield content;
		return;
	}
	for (const block of content) {
		if (block.type === 'text') yield block.text;
	}
}

/**
 * Each skill and agent that the session named with its name as the session gave it. A slash command
 * runs its skill without a `Skill` tool use. A workflow starts its agents without an `Agent` tool use.
 * The hook gives their resolved names. A name without a plugin belongs to Claude Code.
 */
function* nameCallsOf(
	messages: readonly ThreadMessage[],
	{ expansions, started }: Pick<ObservedSession, 'expansions' | 'started'>,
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

	const dispatched = new Set(agents.values());
	for (const { id, type } of started) {
		if (dispatched.has(id) || !type.includes(':')) continue;

		yield { kind: 'agent', name: type, threadId: id, accepted: true } satisfies NameCall;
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
