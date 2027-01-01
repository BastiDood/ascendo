import { settleAll } from '@ascendo/adapter/settle';

import { decide, endOf, type CaseReplies, type Standing } from './decide.ts';
import { caseFacts, type ConversationFacts, type ReplyFacts } from './facts.ts';
import { repliesTo, type Attempt, type Replies } from './link.ts';
import type { Request } from './requests.ts';

export { gateOf, messageFacts, type Gate, type MessageFacts } from './facts.ts';
export { lastOf } from './link.ts';
export { missingRecord } from './records.ts';
export { requestsFor, wantedRuns, type WantedRun } from './requests.ts';
export {
	caseFacts,
	decide,
	endOf,
	repliesTo,
	type Attempt,
	type ConversationFacts,
	type Replies,
	type Request,
};
export type { Decided } from './decide.ts';
export { hasEnded, reusableAttempts, type Chosen, type FinalStanding } from './decide.ts';

/** How a caller finds the facts that a decision lacks. The facts have each answer once it settles. */
export interface Lookups<Reply> {
	/** Whether this machine can send the message after a reply. */
	readonly resume: (reply: Reply) => Promise<void>;
	/** Where the Blocking Graders of the last of `replies` leave the Attempt. It answers the message at `index`. */
	readonly gate: (index: number, replies: Replies<Reply>) => Promise<void>;
}

/** Decides and looks up what a decision lacks until nothing is open. */
export class Resolver<Reply extends ReplyFacts> {
	readonly #factsOf: () => ConversationFacts<Reply>;
	readonly #lookups: Lookups<Reply>;

	constructor(factsOf: () => ConversationFacts<Reply>, lookups: Lookups<Reply>) {
		this.#factsOf = factsOf;
		this.#lookups = lookups;
	}

	async resolve(requests: readonly Request[]) {
		while (true) {
			const decision = decide(this.#factsOf(), requests);
			if (decision.kind === 'decided') return decision;

			const { resume, follow } = decision;
			// oxlint-disable-next-line no-await-in-loop -- an answer can raise another question
			await settleAll([
				...Iterator.from(resume).map(async reply => {
					await this.#lookups.resume(reply);
				}),
				...Iterator.from(follow).map(async replies => {
					await this.#follow(replies);
				}),
			]);
		}
	}

	/** Where an Attempt gets on the way to the message of the Case at `index`. */
	async endFor(index: number, attempt: Attempt<Reply>) {
		const { path } = caseFacts(this.#factsOf(), index);
		return await this.#follow({ case: index, replies: repliesTo(attempt, path) });
	}

	/** Checks one reply after the other until one ends the Attempt. */
	async #follow({ case: index, replies }: CaseReplies<Reply>): Promise<KnownEnd<Reply>> {
		while (true) {
			const view = caseFacts(this.#factsOf(), index);
			const { standing, replies: known } = endOf(view, replies);
			if (standing !== 'unknown') return { standing, replies: known };

			const place = view.path[known.length - 1];
			if (typeof place === 'undefined') throw new TypeError('A reply has no message.');

			// oxlint-disable-next-line no-await-in-loop -- a blocked reply ends the Attempt
			await this.#lookups.gate(place, known);
		}
	}
}

/** Where a stored Attempt gets on the way to the message of a Case. */
interface KnownEnd<Reply> {
	readonly standing: Standing;
	/** Those up to the one that ends the Attempt. */
	readonly replies: Replies<Reply>;
}
