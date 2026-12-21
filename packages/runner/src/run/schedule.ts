import { addAbortListener } from 'node:events';

import { settleAll } from '@ascendo/adapter/settle';
import type { Scheduling } from '@ascendo/core/harness';
import PQueue from 'p-queue';

/** One priority queue for all ready Sessions of the Invocation. */
export class Scheduler {
	readonly #queue: PQueue;
	/** File reads never acquire a Session slot. All Attempts share this separate bound. */
	readonly sources: PQueue;

	constructor(concurrency: number) {
		this.#queue = new PQueue({ concurrency });
		this.sources = new PQueue({ concurrency });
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

export interface Attempts {
	readonly first: number;
	readonly last: number;
}

interface AttemptWork<Session, Result> {
	readonly cached: ReadonlyMap<number, Session>;
	readonly run: (attempt: number, remaining: number) => Promise<Session>;
	readonly grade: (attempt: number, session: Session) => Promise<Result>;
	readonly onFinished: (result: Result) => void;
	readonly interrupt: (attempt: number, error: unknown) => Result;
}

/**
 * Only fresh sequential Sessions depend on the preceding write. Grading starts as soon
 * as its own Session is available. No dependency waits inside the priority queue.
 */
export async function scheduleAttempts<Session, Result>(
	{ first, last }: Attempts,
	order: Scheduling['runs'],
	{ cached, run, grade, interrupt, onFinished }: AttemptWork<Session, Result>,
) {
	let fresh = 0;
	if (order === 'sequential') {
		for (let i = first; i <= last; ++i) if (!cached.has(i)) ++fresh;
	}

	let previous: Promise<Session> | undefined;
	return await settleAll(
		Array.from({ length: last - first + 1 }, async (_, index) => {
			const attempt = first + index;
			let result: Result;
			try {
				const stored = cached.get(attempt);
				if (typeof stored === 'undefined') {
					const session = after(previous, attempt, order === 'sequential' ? fresh : 1);

					if (order === 'sequential') {
						--fresh;
						previous = session;
					}
					result = await grade(attempt, await session);
				} else {
					result = await grade(attempt, stored);
				}
			} catch (error) {
				result = interrupt(attempt, error);
			}
			onFinished(result);
			return result;
		}),
	);

	async function after(
		dependency: Promise<Session> | undefined,
		attempt: number,
		remaining: number,
	) {
		if (typeof dependency !== 'undefined') await dependency;
		return await run(attempt, remaining);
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
