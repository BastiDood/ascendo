import { join } from 'node:path';

/** Enough of a session key to keep the directories of one invocation apart. */
const NAME_LENGTH = 16;

/**
 * One working directory for each session key, below a temporary root of the invocation. The runs of
 * a case and arm then announce the same path, so that a later run reads the prompt cache that an
 * earlier one wrote. They take turns in it, because each run edits its files.
 */
export class Workspaces {
	readonly #root: string;
	/** The last task of each key, settled, so that a failed run frees the directory too. */
	readonly #lanes = new Map<string, Promise<unknown>>();

	constructor(root: string) {
		this.#root = root;
	}

	/**
	 * Runs `task` in the working directory of `key` once every earlier task of `key` has settled. A
	 * task waits here before it asks the scheduler for a slot, so that a waiting run holds none.
	 */
	async run<T>(key: string, task: (cwd: string) => Promise<T>) {
		const current = this.#after(this.#lanes.get(key), key, task);
		this.#lanes.set(key, Promise.allSettled([current]));
		return await current;
	}

	async #after<T>(
		previous: Promise<unknown> | undefined,
		key: string,
		task: (cwd: string) => Promise<T>,
	) {
		await previous;
		return await task(join(this.#root, nameOf(key)));
	}
}

/** The name of the directory of a session key, short enough for every path limit. */
export function nameOf(key: string) {
	return key.slice(0, NAME_LENGTH);
}
