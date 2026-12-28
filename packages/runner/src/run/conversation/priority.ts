import type { Scheduling } from '@ascendo/core/harness';

import type { PlannedMessage } from '#suite/index.ts';

import { longestJudge } from './grade/index.ts';

interface RankedMessage extends Pick<PlannedMessage, 'path'> {
	readonly case: Pick<PlannedMessage['case'], 'judges'>;
}

/** What the Sessions and the Votes of a conversation wait for. The scheduler starts the longest path first. */
export class Priorities {
	readonly #messages: readonly RankedMessage[];
	readonly #votes: Scheduling['votes'];

	constructor(messages: readonly RankedMessage[], votes: Scheduling['votes']) {
		this.#messages = messages;
		this.#votes = votes;
	}

	/**
	 * The Sessions and the Votes on the longest path from the message at `index` on. Only the messages on
	 * the way to a Case of `cases` count.
	 */
	send(index: number, cases: ReadonlySet<number>) {
		const own = cases.has(index) ? this.#votesOn(index) : 0;
		return 1 + Math.max(own, this.after(index, cases));
	}

	/** The same for what waits until the reply at `index` passes its Blocking Graders. */
	after(index: number, cases: ReadonlySet<number>) {
		let longest = 0;
		for (const last of cases) {
			const path = this.#messages[last]?.path;
			if (last === index || typeof path === 'undefined') continue;

			const position = path.indexOf(index);
			if (position === -1) continue;
			longest = Math.max(longest, path.length - position - 1 + this.#votesOn(last));
		}
		return longest;
	}

	#votesOn(index: number) {
		return longestJudge(this.#messages[index]?.case.judges ?? [], this.#votes);
	}
}
