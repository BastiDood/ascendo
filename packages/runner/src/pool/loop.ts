import { settleAll } from '@ascendo/adapter/settle';

/**
 * Calls `work` on each item with at most `concurrency` calls at once. Each worker takes the next
 * item of one shared iterator once its last call is done. No item thus waits in a queue, and the
 * pool reads the items only as the workers take them. A failure ends only its own worker. The pool
 * fails with it once every other worker is done.
 */
export async function forEachConcurrently<Item>(
	items: Iterable<Item>,
	concurrency: number,
	work: (item: Item) => Promise<void>,
) {
	// Each worker would otherwise start at the first item of an array.
	const pending = Iterator.from(items);
	await settleAll(
		Array.from({ length: concurrency }, async () => {
			// oxlint-disable-next-line no-await-in-loop -- a worker takes the next item only once its last call is done
			for (const item of pending) await work(item);
		}),
	);
}
