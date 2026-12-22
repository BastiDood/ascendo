import type {
	SDKMessage,
	SDKResultMessage,
	SDKSystemMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { HarnessDescription, Totals } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { describeSession, reportedTotals } from './result.ts';

/** A subagent as the hook of Claude Code reports its start. */
export interface StartedAgent {
	readonly id: string;
	/** The resolved name. An agent of a plugin has the name `<plugin>:<name>`. */
	readonly type: string;
	/** The last message of the stream before the start. */
	readonly after: string | undefined;
}

export interface RecordedSession {
	readonly started: readonly StartedAgent[];
	readonly messages: readonly SDKMessage[];
	/** Absent when the session never started. */
	readonly init: SDKSystemMessage | undefined;
	/** Absent when the session ended early. */
	readonly result: SDKResultMessage | undefined;
	readonly description: HarnessDescription;
	/** Absent when the session ended without a result. */
	readonly totals?: Totals;
}

/** What the messages of one session reported, observed one message at a time. */
export class SessionRecord {
	readonly #messages: SDKMessage[] = [];
	readonly #started: StartedAgent[] = [];
	#init: SDKSystemMessage | undefined;
	#result: SDKResultMessage | undefined;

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

	start({ id, type }: Pick<StartedAgent, 'id' | 'type'>) {
		const last = this.#messages.at(-1);
		this.#started.push({ id, type, after: last?.uuid });
	}

	/** The session reported a result. The result can name an error. */
	get finished() {
		return typeof this.#result !== 'undefined';
	}

	get session() {
		const init = this.#init;
		const result = this.#result;
		const session: Writable<RecordedSession> = {
			messages: this.#messages,
			started: this.#started,
			init,
			result,
			description: describeSession({ init, result }),
		};
		if (typeof result !== 'undefined') session.totals = reportedTotals(result);
		return session;
	}
}
