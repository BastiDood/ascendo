import type { CostTotals } from '@ascendo/reporter';
import { Adder } from 'd3-array';

import { ownTotals, type SessionKind, type TokenUsage, type Totals } from './session.ts';

export type { KindTotals } from '@ascendo/reporter';
export type { CostTotals };

/**
 * Every session adds its tokens and its cost as it reports them, so that a session whose run is
 * stopped or reused later still counts toward what this invocation spent.
 */
export class Ledger {
	readonly #agent = new Tally();
	readonly #judge = new Tally();
	readonly #recording = new Tally();

	/**
	 * Counts one session whose reports are running totals. Each report adds only what the session
	 * spent since the one before it. `carried` is what its recording spent.
	 */
	meter(kind: SessionKind, carried?: Totals) {
		let counted = carried;
		return (totals: Totals) => {
			this.add(kind, ownTotals(totals, counted));
			counted = totals;
		};
	}

	add(kind: SessionKind, totals: Totals) {
		this.#tallyOf(kind).add(totals);
	}

	#tallyOf(kind: SessionKind) {
		switch (kind) {
			case 'agent':
				return this.#agent;
			case 'judge':
				return this.#judge;
			case 'recording':
				return this.#recording;
		}
	}

	get totals() {
		return {
			agent: this.#agent.totals,
			judge: this.#judge.totals,
			recording: this.#recording.totals,
		} satisfies CostTotals;
	}
}

/** One session without a cost leaves the cost of its kind unknown, so that no total understates it. */
class Tally {
	#inputTokens = 0;
	#outputTokens = 0;
	#cacheReadInputTokens = 0;
	#cacheCreationInputTokens = 0;
	/** Sums the costs without the rounding error that adding floats one by one collects. */
	readonly #costUsd = new Adder();
	#priced = true;

	add({ costUsd, usage }: Totals) {
		for (const {
			inputTokens,
			outputTokens,
			cacheReadInputTokens,
			cacheCreationInputTokens,
		} of Object.values(usage)) {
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
