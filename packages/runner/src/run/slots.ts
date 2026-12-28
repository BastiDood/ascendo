import { addAbortListener } from 'node:events';

import PQueue from 'p-queue';

/** One priority queue for all ready Sessions of the Invocation. */
export class SlotQueue {
	readonly #queue: PQueue;

	constructor(concurrency: number) {
		this.#queue = new PQueue({ concurrency });
	}

	/** Forward cancellation to the queue only while waiting. A running Session keeps its slot until settlement. */
	async run<T>(priority: number, signal: AbortSignal, task: () => Promise<T>) {
		signal.throwIfAborted();
		const waiting = new AbortController();
		using relay = addAbortListener(signal, () => {
			waiting.abort(signal.reason);
		});
		return await this.#queue.add(
			async () => {
				relay[Symbol.dispose]();
				signal.throwIfAborted();
				return await task();
			},
			{ priority, signal: waiting.signal },
		);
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
		return await this.#queue.run(priority, AbortSignal.any([this.signal, opening]), task);
	}
}
