import { join } from 'node:path';

/** Enough of a session key to keep the directories of one invocation apart. */
const NAME_LENGTH = 16;

/** The directories of one session: its `HOME`, and its working directory below it. */
export interface SessionPaths {
	readonly home: string;
	readonly cwd: string;
}

/**
 * One home for each session key, below a temporary root of the invocation. The runs of a case and
 * condition then announce the same paths, so that a later run reads the prompt cache that an earlier one
 * wrote. They take turns in it, because each run edits its files.
 */
export class Homes {
	readonly #root: string;
	/** The last task of each key, settled, so that a failed run frees the home too. */
	readonly #turns = new Map<string, Promise<unknown>>();

	constructor(root: string) {
		this.#root = root;
	}

	/**
	 * Runs `task` in the home of `key` once every earlier task of `key` has settled. A task waits
	 * here before it asks the scheduler for a slot, so that a waiting run holds none.
	 */
	async run<T>(key: string, task: (paths: SessionPaths) => Promise<T>) {
		const current = this.#after(this.#turns.get(key), key, task);
		this.#turns.set(key, Promise.allSettled([current]));
		return await current;
	}

	async #after<T>(
		previous: Promise<unknown> | undefined,
		key: string,
		task: (paths: SessionPaths) => Promise<T>,
	) {
		await previous;
		return await task(sessionPathsOf(join(this.#root, nameOf(key)), 'workspace'));
	}
}

/** The home and the working directory `cwd` below it. */
export function sessionPathsOf(home: string, cwd: string) {
	return { home, cwd: join(home, cwd) } satisfies SessionPaths;
}

/** The name of the directory of a session key, short enough for every path limit. */
export function nameOf(key: string) {
	return key.slice(0, NAME_LENGTH);
}
