import type {
	SDKAssistantMessage,
	SDKMessage,
	SDKUserMessage,
	UserPromptExpansionHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import type { AgentOutcome, AgentPlugin, Invoked } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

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

/** A message of a thread with only the fields that name a skill or an agent. */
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

interface NamedSession {
	/** The messages of every thread, subagents included. */
	readonly messages: readonly ThreadMessage[];
	readonly expansions: readonly Expansion[];
	readonly init: Listed | undefined;
	readonly started: readonly Pick<StartedAgent, 'id' | 'type'>[];
}

/**
 * Each skill and agent that the session ran. A `Skill` or an `Agent` tool use and a slash command name a
 * skill, an agent, or a command, which `resolverOf` resolves. An unknown name can load any plugin.
 *
 * Claude Code answers a call that it rejects or that throws with an error result. Such a call is no run
 * when its name leads to no excerpt. Its name still counts as unmapped. A call can throw after its
 * subagent has run.
 */
export function invokedOf(
	{ messages, expansions, init, started }: NamedSession,
	plugins: readonly Pick<AgentPlugin, 'name' | 'scope'>[],
) {
	const rejected = rejectedIn(messages);
	const resolve = resolverOf(init, plugins);
	const invoked: Invoked[] = [];
	const result: Writable<Pick<AgentOutcome, 'invoked' | 'unmapped'>> = { invoked };
	const nameCalls = nameCallsOf({ expansions, started }, rejected, messages);
	for (const { kind, name, accepted, ...origin } of nameCalls) {
		const resolution = resolve(kind, name);
		switch (resolution.type) {
			case 'excerpt': {
				const { plugin, name, excerpt } = resolution;
				invoked.push({ ...origin, kind, plugin, name, excerpt });
				break;
			}
			case 'harness':
				if (accepted) invoked.push({ ...origin, kind, name });
				break;
			case 'unknown':
				result.unmapped = true;
				if (accepted) invoked.push({ ...origin, kind, name });
				break;
		}
	}
	return result;
}

/** The ID of each tool use that got an error result. */
function rejectedIn(messages: Iterable<ThreadMessage>) {
	const rejected = new Set<string>();
	for (const message of messages) {
		if (message.type !== 'user' || typeof message.message.content === 'string') continue;
		for (const block of message.message.content) {
			if (block.type === 'tool_result' && block.is_error === true) {
				rejected.add(block.tool_use_id);
			}
		}
	}
	return rejected;
}

/**
 * Each skill and agent that the session named with its name as the session gave it. A slash command
 * runs its skill without a `Skill` tool use. A workflow starts its agents without an `Agent` tool use.
 * The hook gives their resolved names. A name without a plugin belongs to Claude Code.
 */
function* nameCallsOf(
	{ expansions, started }: Pick<NamedSession, 'expansions' | 'started'>,
	rejected: ReadonlySet<string>,
	messages: readonly ThreadMessage[],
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
