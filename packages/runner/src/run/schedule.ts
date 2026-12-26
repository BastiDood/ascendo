import { addAbortListener } from 'node:events';

import PQueue from 'p-queue';

/** One priority queue for all ready Sessions of the Invocation. */
export class Scheduler {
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
	readonly #scheduler: Scheduler;

	constructor(scheduler: Scheduler, signal: AbortSignal) {
		this.#scheduler = scheduler;
		this.signal = signal;
	}

	async run<T>(priority: number, task: () => Promise<T>) {
		return await this.#scheduler.run(priority, this.signal, task);
	}
}
