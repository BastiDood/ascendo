import type { HarnessDescription, Totals } from '@ascendo/core/harness';
import type { ThreadEvent, ThreadItem, Usage } from '@openai/codex-sdk';
import type { Writable } from 'type-fest';

import { tokensOf } from '#tokens.ts';

export interface TurnResult {
	readonly items: readonly ThreadItem[];
	readonly session: HarnessDescription;
	/** Absent when the turn never started a thread. */
	readonly threadId?: string;
	/** Absent when the turn never completed. */
	readonly totals?: Totals;
	/** A command started and never ended. No rollout tells what it was. */
	readonly unfinished: boolean;
}

/** What the events of one turn reported, observed one event at a time. */
export class TurnRecord {
	readonly #model: string;
	readonly #onTotals: (totals: Totals) => void;
	readonly #items: ThreadItem[] = [];
	readonly #errors: string[] = [];
	/** The IDs of the commands that run. */
	readonly #running = new Set<string>();
	#totals: Totals | undefined;

	/** `onTotals` receives the totals as soon as the turn completes. */
	constructor(model: string, onTotals: (totals: Totals) => void) {
		this.#model = model;
		this.#onTotals = onTotals;
	}

	observe(event: ThreadEvent) {
		switch (event.type) {
			case 'item.completed':
				this.#items.push(event.item);
				this.#running.delete(event.item.id);
				break;
			case 'item.started':
				if (event.item.type === 'command_execution') this.#running.add(event.item.id);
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

	result(threadId: string | null, durationMs: number) {
		const totals = this.#totals;
		const session: Writable<HarnessDescription> = {
			model: this.#model,
			outcome: typeof totals === 'undefined' ? 'failed' : 'completed',
			durationMs,
			errors: this.#failures(),
		};
		const result: Writable<TurnResult> = {
			items: this.#items,
			session,
			unfinished: this.#running.size > 0,
		};
		if (threadId !== null) result.threadId = threadId;
		if (typeof totals !== 'undefined') result.totals = totals;
		return result;
	}

	#failures() {
		if (this.completed) return [];
		return this.#errors.length > 0 ? this.#errors : ['The session ended without a result.'];
	}
}

/**
 * The tokens of the thread without a price. Because the thread reports its totals, a continued
 * session also counts what the messages before it spent, which the Runner subtracts.
 */
function totalsOf(model: string, usage: Usage) {
	return { usage: new Map([[model, tokensOf(usage)]]) } satisfies Totals;
}
