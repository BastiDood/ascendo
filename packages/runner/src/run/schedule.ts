import type { Scheduling } from '@ascendo/core/harness';
import PQueue from 'p-queue';

/** One queue of slots for every harness of the invocation. A waiting session with a higher priority starts first. */
export class Scheduler {
	readonly #queue: PQueue;

	constructor(concurrency: number) {
		this.#queue = new PQueue({ concurrency });
	}

	/** The slots as one harness sees them: once `signal` aborts, its waiting sessions end without work. */
	slotsFor(signal: AbortSignal, runs: Scheduling['runs']) {
		return new Slots(this.#queue, signal, runs);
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

	readonly runs: Scheduling['runs'];
	readonly #turns = new Map<string, Promise<void>>();

	constructor(queue: PQueue, signal: AbortSignal, runs: Scheduling['runs']) {
		this.runs = runs;
		this.#queue = queue;
		this.#signal = signal;
	}

	/** A sequential Run waits outside the queue. Failure releases the next Run of its Session Key. */
	async runAttempt<T>(key: string, priority: number, task: () => Promise<T>) {
		if (this.runs === 'parallel') return await this.run(priority, task);

		const previous = this.#turns.get(key);
		const turn: PromiseWithResolvers<void> = Promise.withResolvers();
		this.#turns.set(key, turn.promise);
		try {
			await previous;
			return await this.run(priority, task);
		} finally {
			turn.resolve();
			if (this.#turns.get(key) === turn.promise) this.#turns.delete(key);
		}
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
