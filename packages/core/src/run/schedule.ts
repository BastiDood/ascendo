import PQueue from 'p-queue';

/** A waiting session with a higher priority starts first. */
export class Scheduler {
	readonly #queue: PQueue;
	readonly #signal: AbortSignal;

	constructor(concurrency: number, signal: AbortSignal) {
		this.#queue = new PQueue({ concurrency });
		this.#signal = signal;

		// `clear` rejects the waiting sessions. A `signal` on `add` would also settle a running one,
		// which frees its slot before the session ends.
		signal.addEventListener('abort', () => this.#queue.clear(), { once: true });
	}

	async run<T>(priority: number, task: () => Promise<T>) {
		this.#signal.throwIfAborted();
		return await this.#queue.add(task, { priority });
	}
}
