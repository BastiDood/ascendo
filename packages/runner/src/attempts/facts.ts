import type { NonEmptyTuple } from 'type-fest';

import type { CurrentDigests, ReusableSession, StoredChain } from '#reuse/index.ts';

import type { Attempt, LinkedSession } from './link.ts';

/** What the decision reads of a stored Session: its record and the names of its scores. */
export interface ReplyFacts extends ReusableSession, LinkedSession {
	/** The digest of each Grader that scored it. */
	readonly scores: ReadonlySet<string>;
	/** This machine has its Evidence. */
	readonly local: boolean;
}

/** One score that a reply needs. */
export interface NeededScore {
	/** Null for a Code Grader that runs on every Invocation. */
	readonly digest: string | null;
	/** A fresh one reads a Workspace that the Evidence of every earlier reply rebuilds. */
	readonly needsPriorWorkspace: boolean;
}

/** One message of the conversation. */
export interface MessageFacts<Reply extends ReplyFacts> {
	/** The scores of the Blocking Graders before the last message and of every Grader after it. */
	readonly scores: readonly NeededScore[];
	readonly chain: StoredChain<Reply>;
}

/**
 * A Blocked Attempt has no reply to the messages after its last one. This record tells for which inputs
 * of the missed messages it counts.
 */
export interface BlockedFacts {
	/** The ID of the Session that a Grader blocked. */
	readonly session: string;
	/** The digest of everything that a missed message can reach. */
	readonly state: Readonly<Record<string, string>>;
	/** The digest of each Grader that would have run on the missed messages. */
	readonly scores: readonly string[];
}

/** Where the Blocking Graders of a reply leave its Attempt. */
export type Gate = 'open' | 'blocked';

/** Everything that decides which Attempts of one conversation count. */
export interface ConversationFacts<Reply extends ReplyFacts> {
	readonly messages: Readonly<NonEmptyTuple<MessageFacts<Reply>>>;
	readonly blocked: readonly BlockedFacts[];
	/** The current digest of everything that a Session of the conversation can reach. */
	readonly digests: CurrentDigests;
	/** By the ID of the Session. An absent one was not asked for yet. */
	readonly gates: ReadonlyMap<string, Gate>;
	/** Whether this machine can send the message after a Session. An absent one was not asked for yet. */
	readonly resumable: ReadonlyMap<string, boolean>;
	/** The IDs of the Sessions that this Invocation ran with the errored ones. */
	readonly own: ReadonlySet<string>;
}

/** Whether this machine has or can compute every score of the reply at `index`. */
export function covers<Reply extends ReplyFacts>(
	messages: readonly MessageFacts<Reply>[],
	attempt: Attempt<Reply>,
	index: number,
) {
	const reply = attempt[index];
	const message = messages[index];
	if (typeof reply === 'undefined' || typeof message === 'undefined') {
		throw new TypeError(`The conversation has no reply \`${index}\`.`);
	}
	return message.scores.every(score => isAvailable(score, reply.scores, attempt, index));
}

/** `known` holds the digests of the scores that the Store has. */
export function isAvailable(
	{ digest, needsPriorWorkspace }: NeededScore,
	known: ReadonlySet<string>,
	attempt: Attempt<ReplyFacts>,
	index: number,
) {
	if (digest !== null && known.has(digest)) return true;
	return needsPriorWorkspace
		? attempt.slice(0, index + 1).every(({ local }) => local)
		: attempt[index]?.local === true;
}
