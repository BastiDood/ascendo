import { availableParallelism } from 'node:os';

import { forEachConcurrently } from './loop.ts';

/**
 * The workers of every pool: the parallelism of the machine, read once per process. Every `fs` call
 * waits for the libuv threadpool anyway.
 */
const WORKERS = availableParallelism();

/** Calls `work` on each item with as many calls at once as the machine runs in parallel. */
export async function forEachInPool<Item>(
	items: Iterable<Item>,
	work: (item: Item) => Promise<void>,
) {
	await forEachConcurrently(items, WORKERS, work);
}
