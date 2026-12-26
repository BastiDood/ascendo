import { addAbortListener } from 'node:events';

import { settleAll } from '@ascendo/adapter/settle';
import type { Scheduling } from '@ascendo/core/harness';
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

export async function castVotes<T>(
	count: number,
	order: Scheduling['votes'],
	cast: (vote: number, remaining: number) => Promise<T>,
) {
	const ballots: T[] = [];
	if (voteSteps(count, order) === 2) ballots.push(await cast(1, 2));

	const start = ballots.length + 1;
	const others = await settleAll(
		Array.from(
			{ length: count - ballots.length },
			async (_, index) => await cast(start + index, 1),
		),
	);
	return [...ballots, ...others];
}

/** The first Vote adds a dependency only when other Votes wait for it. */
export function voteSteps(count: number, order: Scheduling['votes']) {
	if (count === 1) return 1;
	return order === 'first-then-parallel' ? 2 : 1;
}
