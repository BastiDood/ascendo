import type { Scheduling } from '@ascendo/core/harness';

/**
 * The first Session of a conversation can write the prompt prefix that all of them share. The others
 * then wait for it and read the prefix from the cache of the provider.
 */
export class Warmup {
	readonly #runs: Scheduling['runs'];
	#first?: Promise<unknown>;

	constructor(runs: Scheduling['runs']) {
		this.#runs = runs;
	}

	/** Runs `send` once it can read the prefix. `waiting` is the one step of the Sessions that depend on it. */
	async run<Reply>(send: (waiting: number) => Promise<Reply>) {
		if (this.#runs === 'parallel') return await send(0);

		if (typeof this.#first === 'undefined') {
			const first = send(1);
			this.#first = first;
			return await first;
		}

		await this.#first;
		return await send(0);
	}
}
