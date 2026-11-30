import type { HarnessDescription, Totals } from '@ascendo/core/adapter';
import type { ThreadEvent, ThreadItem, Usage } from '@openai/codex-sdk';
import type { Writable } from 'type-fest';

export interface TurnResult {
	readonly items: readonly ThreadItem[];
	readonly session: HarnessDescription;
	/** Absent when the turn never started a thread. */
	readonly threadId?: string;
	/** Absent when the turn never completed. */
	readonly totals?: Totals;
}

/** What the events of one turn reported, observed one event at a time. */
export class TurnRecord {
	readonly #model: string;
	readonly #onTotals: (totals: Totals) => void;
	readonly #items: ThreadItem[] = [];
	readonly #errors: string[] = [];
	#totals: Totals | undefined;

	/** `onTotals` receives the totals as soon as the turn completes. */
	constructor(model: string, onTotals: (totals: Totals) => void) {
		this.#model = model;
		this.#onTotals = onTotals;
	}

	observe(event: ThreadEvent) {
		switch (event.type) {
			case 'item.completed':
				// Codex also sends items that the SDK does not type, such as the call that spawns a
				// subagent. The raw log keeps them.
				if (isTyped(event.item.type)) this.#items.push(event.item);
				break;
			case 'turn.completed': {
				const totals = totalsOf(this.#model, event.usage);
				this.#totals = totals;
				this.#onTotals(totals);
				break;
			}
			case 'turn.failed':
				this.#errors.push(event.error.message);
				break;
			case 'error':
				this.#errors.push(event.message);
				break;
			case 'thread.started':
			case 'turn.started':
			case 'item.started':
			case 'item.updated':
				break;
		}
	}

	get completed() {
		return typeof this.#totals !== 'undefined';
	}

	/** A turn that reported an error and never completed. */
	get failed() {
		return !this.completed && this.#errors.length > 0;
	}

	/**
	 * Codex reports a rejected request only as text. Codex also reports each retry of a request as an
	 * error, which a completed turn recovered from.
	 */
	get rateLimited() {
		return !this.completed && this.#errors.some(message => isRateLimit(message));
	}

	result(threadId: string | null, durationMs: number) {
		const totals = this.#totals;
		const session: Writable<HarnessDescription> = {
			model: this.#model,
			outcome: typeof totals === 'undefined' ? 'failed' : 'completed',
			durationMs,
			errors: this.#failures(),
		};
		const result: Writable<TurnResult> = { items: [...this.#items], session };
		if (threadId !== null) result.threadId = threadId;
		if (typeof totals !== 'undefined') result.totals = totals;
		return result;
	}

	#failures() {
		if (this.completed) return [];
		return this.#errors.length > 0
			? [...this.#errors]
			: ['The session ended without a result.'];
	}
}

/** An item type that the SDK types, checked at runtime because Codex sends others. */
function isTyped(type: string) {
	switch (type) {
		case 'agent_message':
		case 'reasoning':
		case 'command_execution':
		case 'file_change':
		case 'mcp_tool_call':
		case 'web_search':
		case 'todo_list':
		case 'error':
			return true;
		default:
			return false;
	}
}

/**
 * The tokens of the thread, without a price. Codex counts the cached and the newly cached input
 * tokens in `input_tokens`, so the rest is the input that no cache holds. `output_tokens` already
 * holds the reasoning tokens. The thread reports its totals, so a continued session also counts what
 * its recording spent, which core subtracts.
 */
function totalsOf(model: string, usage: Usage) {
	const {
		input_tokens: input,
		cached_input_tokens: cached,
		cache_write_input_tokens: written,
		output_tokens: output,
	} = usage;
	return {
		usage: {
			[model]: {
				inputTokens: Math.max(0, input - cached - written),
				outputTokens: output,
				cacheReadInputTokens: cached,
				cacheCreationInputTokens: written,
			},
		},
	} satisfies Totals;
}

/** A rejection by a rate or usage limit stops the invocation, so that no session stores an error that a later run could avoid. */
function isRateLimit(message: string) {
	return /rate.?limit|usage limit|quota|\b429\b/iv.test(message);
}
