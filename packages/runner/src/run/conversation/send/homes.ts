import { join } from 'node:path';

import { nameOf, sessionPathsOf } from '#run/conversation/homes.ts';

/** The homes of the new Sessions of one conversation. Any two of them can run at the same time. */
export class SessionHomes {
	readonly #root: string;
	readonly #reserved = new Set<string>();
	#taken = 0;

	constructor(root: string) {
		this.#root = root;
	}

	/** Keeps the state directory of an earlier Session free. A Harness can install the Plugins there again. */
	reserve(state: string) {
		this.#reserved.add(state);
	}

	next(key: string) {
		const home = join(this.#root, nameOf(key));
		while (true) {
			const paths = sessionPathsOf(`${home}-${++this.#taken}`, '+workspace');
			if (!this.#reserved.has(paths.state)) return paths;
		}
	}
}
