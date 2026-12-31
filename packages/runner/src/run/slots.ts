import { addAbortListener } from 'node:events';
import { nextTick } from 'node:process';

import PQueue from 'p-queue';

/** One priority queue for all ready Sessions of the Invocation. */
export class SlotQueue {
	readonly #queue: PQueue;
	readonly #resume;

	constructor(concurrency: number) {
		this.#queue = new PQueue({ concurrency });
		this.#resume = this.#queue.start.bind(this.#queue);
	}

	/** Forward cancellation to the queue only while waiting. A running Session keeps its slot until settlement. */
	async run<T>(priority: number, signal: AbortSignal, task: () => Promise<T>) {
		signal.throwIfAborted();
		const waiting = new AbortController();
		using relay = addAbortListener(signal, () => {
			waiting.abort(signal.reason);
		});
		// A finishing task can still count as pending when the first contender arrives.
		if (this.#queue.size === 0) this.#dispatch();
		return await this.#queue.add(
			async () => {
				relay[Symbol.dispose]();
				signal.throwIfAborted();
				try {
					return await task();
				} finally {
					if (this.#queue.size > 0) this.#dispatch();
				}
			},
			{ priority, signal: waiting.signal },
		);
	}

	/**
	 * Let immediately ready work compete before the queue gives away a slot.
	 * A microtask here would run before the caller of `run` gets its result.
	 */
	#dispatch() {
		if (this.#queue.isPaused) return;
		this.#queue.pause();
		nextTick(this.#resume);
	}
}

/** The shared queue with the stop of one harness. */
export class Slots {
	readonly signal: AbortSignal;
	readonly #queue: SlotQueue;

	constructor(queue: SlotQueue, signal: AbortSignal) {
		this.#queue = queue;
		this.signal = signal;
	}

	/** `opening` also ends the wait. It never ends a running task. */
	async run<T>(priority: number, task: () => Promise<T>, opening = this.signal) {
		const signal = opening === this.signal ? opening : AbortSignal.any([this.signal, opening]);
		return await this.#queue.run(priority, signal, task);
	}

	/** Path lengths are integers. A Vote wins a tie but cannot overtake a longer path. */
	async vote<T>(depth: number, task: () => Promise<T>) {
		const priority = depth + 0.5;
		return await this.#queue.run(priority, this.signal, task);
	}
}
