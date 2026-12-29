import type { HarnessSessions } from '@ascendo/core/harness';
import { Adder } from 'd3-array';

import { ownTotals, type TokenUsage, type Totals } from '#session/index.ts';

/** A harness that runs the agent Sessions or casts the Votes of this Invocation. */
export interface StartedHarness {
	readonly sessions: HarnessSessions;
	/** No key covers it, so that an upgrade reuses the store and marks what it reuses as stale. */
	readonly version: string;
	readonly meter: Meter;
}

export interface StartedJudge extends StartedHarness {
	readonly maxRetries: number;
}

/**
 * Every session adds its tokens and its cost as it reports them, so that a session whose run is
 * stopped or reused later still counts toward what this invocation spent.
 */
export class Meter {
	#inputTokens = 0;
	#outputTokens = 0;
	#cacheReadInputTokens = 0;
	#cacheCreationInputTokens = 0;
	/** Sums the costs without the rounding error that adding floats one by one collects. */
	readonly #costUsd = new Adder();
	/** One session without a cost leaves the cost unknown, so that no total understates it. */
	#priced = true;

	/**
	 * Counts one session whose reports are running totals. Each report adds only what the session
	 * spent since the one before it. `carried` is what the messages before it spent.
	 */
	start(carried?: Totals) {
		let counted = carried;
		return (totals: Totals) => {
			this.add(ownTotals(totals, counted));
			counted = totals;
		};
	}

	add({ costUsd, usage }: Totals) {
		for (const {
			inputTokens,
			outputTokens,
			cacheReadInputTokens,
			cacheCreationInputTokens,
		} of usage.values()) {
			this.#inputTokens += inputTokens;
			this.#outputTokens += outputTokens;
			this.#cacheReadInputTokens += cacheReadInputTokens;
			this.#cacheCreationInputTokens += cacheCreationInputTokens;
		}

		if (typeof costUsd === 'undefined') this.#priced = false;
		else this.#costUsd.add(costUsd);
	}

	get totals() {
		const tokens = {
			inputTokens: this.#inputTokens,
			outputTokens: this.#outputTokens,
			cacheReadInputTokens: this.#cacheReadInputTokens,
			cacheCreationInputTokens: this.#cacheCreationInputTokens,
		} satisfies TokenUsage;
		return this.#priced ? { ...tokens, costUsd: this.#costUsd.valueOf() } : tokens;
	}
}
