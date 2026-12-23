import type {
	HookInput,
	SDKMessage,
	SDKResultMessage,
	SDKSystemMessage,
	UserPromptExpansionHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import type { HarnessDescription, Totals } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { nameCallByTool } from '#inputs.ts';

import { describeSession, reportedTotals } from './result.ts';

/** A subagent as the hook of Claude Code reports its start. */
export interface StartedAgent {
	readonly id: string;
	/** The resolved name. An agent of a plugin has the name `<plugin>:<name>`. */
	readonly type: string;
}

/** Claude Code gives the agent of a hook an ID with this prefix. No message shows its calls. */
const HOOK_AGENT = 'hook-agent-';

export interface RecordedSession {
	/** The ID of the message with the prompt. */
	readonly prompt: string;
	readonly started: readonly StartedAgent[];
	/** Each slash command that Claude Code expanded. */
	readonly expansions: readonly UserPromptExpansionHookInput[];
	/** The agent of a hook loaded a skill. No message names it. */
	readonly hidesName: boolean;
	readonly messages: readonly SDKMessage[];
	/** Absent when the session never started. */
	readonly init: SDKSystemMessage | undefined;
	/** Absent when the session ended early. */
	readonly result: SDKResultMessage | undefined;
	readonly description: HarnessDescription;
	/** Absent when the session ended without a result. */
	readonly totals?: Totals;
}

/** What the messages and the callbacks of one session reported, observed one at a time. */
export class SessionRecord {
	readonly #prompt: string;
	readonly #messages: SDKMessage[] = [];
	readonly #started: StartedAgent[] = [];
	readonly #expansions: UserPromptExpansionHookInput[] = [];
	#hidesName = false;
	#init: SDKSystemMessage | undefined;
	#result: SDKResultMessage | undefined;

	constructor(prompt: string) {
		this.#prompt = prompt;
	}

	observe(message: SDKMessage) {
		this.#messages.push(message);
		switch (message.type) {
			case 'result':
				this.#result = message;
				break;
			case 'system':
				if (message.subtype === 'init') this.#init = message;
				break;
			case 'assistant':
			case 'auth_status':
			case 'conversation_reset':
			case 'prompt_suggestion':
			case 'rate_limit_event':
			case 'stream_event':
			case 'tool_progress':
			case 'tool_use_summary':
			case 'user':
				break;
		}
	}

	/** Observes the input of a callback. Tells whether the log needs it. */
	watch(input: HookInput) {
		if (input.hook_event_name === 'SubagentStart') {
			// Only this event names the agents of a workflow.
			this.#started.push({ id: input.agent_id, type: input.agent_type });
			return true;
		}

		if (!('tool_use_id' in input) || input.hook_event_name === 'PreSkillShellCommand') {
			if (input.hook_event_name === 'UserPromptExpansion') this.#expansions.push(input);
			return true;
		}

		// The stream shows the call of any other agent.
		if (input.agent_id?.startsWith(HOOK_AGENT) !== true) return false;

		const { tool_name: tool, tool_input: call } = input;
		this.#hidesName ||= typeof nameCallByTool(tool, call) !== 'undefined';
		return true;
	}

	/** The session reported a result. The result can name an error. */
	get finished() {
		return typeof this.#result !== 'undefined';
	}

	get session() {
		const init = this.#init;
		const result = this.#result;
		const session: Writable<RecordedSession> = {
			prompt: this.#prompt,
			messages: this.#messages,
			started: this.#started,
			expansions: this.#expansions,
			hidesName: this.#hidesName,
			init,
			result,
			description: describeSession({ init, result }),
		};
		if (typeof result !== 'undefined') session.totals = reportedTotals(result);
		return session;
	}
}
