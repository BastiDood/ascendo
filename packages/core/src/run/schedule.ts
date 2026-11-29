import PQueue from 'p-queue';

/** One queue of slots for every harness of the invocation. A waiting session with a higher priority starts first. */
export class Scheduler {
	readonly #queue: PQueue;

	constructor(concurrency: number) {
		this.#queue = new PQueue({ concurrency });
	}

	/** The slots as one harness sees them: once `signal` aborts, its waiting sessions end without work. */
	slotsFor(signal: AbortSignal) {
		return new Slots(this.#queue, signal);
	}
}

/**
 * A stop ends the waiting sessions of its harness. A waiting session that gets a slot after the stop
 * throws at once, so that it frees the slot without work. A `signal` on `add` would also settle a
 * running session, which frees its slot before the session ends.
 */
export class Slots {
	readonly #queue: PQueue;
	readonly #signal: AbortSignal;

	constructor(queue: PQueue, signal: AbortSignal) {
		this.#queue = queue;
		this.#signal = signal;
	}

	async run<T>(priority: number, task: () => Promise<T>) {
		this.#signal.throwIfAborted();
		return await this.#queue.add(
			async () => {
				this.#signal.throwIfAborted();
				return await task();
			},
			{ priority },
		);
	}
}
