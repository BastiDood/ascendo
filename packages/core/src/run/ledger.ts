import type { SessionKind } from './session.ts';

export interface CostTotals {
	readonly agentUsd: number;
	readonly judgeUsd: number;
	readonly recordingUsd: number;
}

/**
 * Every session adds its cost when it ends, so that a session whose run is stopped or reused later
 * still counts toward what this invocation spent.
 */
export class Ledger {
	#agent = 0;
	#judge = 0;
	#recording = 0;

	add(kind: SessionKind, costUsd: number) {
		switch (kind) {
			case 'agent':
				this.#agent += costUsd;
				break;
			case 'judge':
				this.#judge += costUsd;
				break;
			case 'recording':
				this.#recording += costUsd;
				break;
		}
	}

	get totals() {
		return {
			agentUsd: this.#agent,
			judgeUsd: this.#judge,
			recordingUsd: this.#recording,
		} satisfies CostTotals;
	}
}
