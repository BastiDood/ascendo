import type { InterruptedRun, GraderOutcome, VoteError } from '@ascendo/reporter';
import type { NonEmptyTuple } from 'type-fest';

import {
	withDeclared,
	type CurrentDigests,
	type DeclaredUse,
	type ReusableSession,
	type StoredChain,
} from '#reuse/index.ts';

import type { Attempt, LinkedSession, Replies } from './link.ts';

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
export type Gate = 'open' | 'blocked' | Unscored | MissingPrerequisite;

interface MissingPrerequisite {
	readonly prerequisite: NonNullable<InterruptedRun['prerequisite']>;
}

/** One confirmed failure settles the premise even if another Blocking Grader lacks Evidence. */
export function gateOf(
	subject: string,
	id: string,
	index: number,
	checks: readonly GraderOutcome[],
): Gate {
	let unavailable = false;
	for (const { score, value } of checks) {
		if (value === null) unavailable = true;
		else if (score < 1) return 'blocked';
	}
	return unavailable ? { prerequisite: { case: subject, id, index, checks } } : 'open';
}

interface Unscored {
	readonly voteError: VoteError;
}

/** What is known of the Sessions of one conversation. */
interface KnownFacts {
	/** The current digest of everything that a Session of the conversation can reach. */
	readonly digests: CurrentDigests;
	/** By the ID of the Session. An absent one was not asked for yet. */
	readonly gates: ReadonlyMap<string, Gate>;
	/** Whether this machine can send the message after a Session. An absent one was not asked for yet. */
	readonly resumable: ReadonlyMap<string, boolean>;
	/** The IDs of the Sessions that this Invocation ran with the errored ones. */
	readonly own: ReadonlySet<string>;
}

/** One message of the conversation. */
export interface MessageFacts<Reply extends ReplyFacts> {
	/** The indexes of the messages from the first one to this one. */
	readonly path: Readonly<NonEmptyTuple<number>>;
	/** The score of every Grader of its Case. */
	readonly scores: readonly NeededScore[];
	/** Those of the Blocking Graders. A Case after this one needs no other. */
	readonly blocking: readonly NeededScore[];
	readonly chain: StoredChain<Reply>;
	/** The Attempts that a Grader ended before this message. */
	readonly blocked: readonly BlockedFacts[];
}

/**
 * The facts of one planned message with what the Store holds of it. `asc run` and `asc list` share it.
 * Neither can thus forget that a Case uses what it declares.
 */
export function messageFacts<Reply extends ReplyFacts>(
	{ path, declared }: PlannedFacts,
	{ scores, blocking }: Pick<MessageFacts<Reply>, 'scores' | 'blocking'>,
	{ chain, blocked }: Pick<MessageFacts<Reply>, 'chain' | 'blocked'>,
	digests: CurrentDigests,
) {
	const missed = blocked.map(({ state }) => state);
	return {
		scores,
		blocking,
		path,
		chain: withDeclared(chain, declared, digests, missed),
		blocked,
	} satisfies MessageFacts<Reply>;
}

interface PlannedFacts extends Pick<MessageFacts<ReplyFacts>, 'path'> {
	readonly declared: DeclaredUse;
}

/** Everything that decides which Attempts of one conversation count. */
export interface ConversationFacts<Reply extends ReplyFacts> extends KnownFacts {
	/** Each message comes after the one that it follows. */
	readonly messages: Readonly<NonEmptyTuple<MessageFacts<Reply>>>;
	/** The stored Attempts whose replies hold. Only a new Session changes them. */
	readonly attempts: readonly Attempt<Reply>[];
}

/** One message on the way to that of a Case with the scores that the Case needs of its reply. */
interface StepFacts<Reply extends ReplyFacts> {
	readonly scores: readonly NeededScore[];
	readonly chain: StoredChain<Reply>;
}

/** The part of a conversation that one Case reads: the messages up to its own. */
export interface CaseFacts<Reply extends ReplyFacts> extends KnownFacts {
	readonly path: Readonly<NonEmptyTuple<number>>;
	readonly messages: Readonly<NonEmptyTuple<StepFacts<Reply>>>;
	readonly blocked: readonly BlockedFacts[];
}

/** The view of the Case whose message is at `index`. */
export function caseFacts<Reply extends ReplyFacts>(
	{
		messages,
		digests,
		gates,
		resumable,
		own,
	}: Pick<ConversationFacts<Reply>, 'messages' | 'digests' | 'gates' | 'resumable' | 'own'>,
	index: number,
) {
	const { path, blocked } = messageAt(messages, index);
	const [origin, ...others] = path;
	return {
		path,
		messages: [stepAt(origin), ...others.map(step => stepAt(step))],
		blocked,
		digests,
		gates,
		resumable,
		own,
	} satisfies CaseFacts<Reply>;

	function stepAt(step: number) {
		const { scores, blocking, chain } = messageAt(messages, step);
		return { scores: step === index ? scores : blocking, chain };
	}
}

function messageAt<Reply extends ReplyFacts>(
	messages: readonly MessageFacts<Reply>[],
	index: number,
) {
	const message = messages[index];
	if (typeof message === 'undefined') throw new TypeError(`No message \`${index}\`.`);
	return message;
}

/** Whether this machine has or can compute every score of the reply at `index`. */
export function covers<Reply extends ReplyFacts>(
	messages: CaseFacts<Reply>['messages'],
	replies: Replies<Reply>,
	index: number,
) {
	const reply = replies[index];
	const message = messages[index];
	if (typeof reply === 'undefined' || typeof message === 'undefined') {
		throw new TypeError(`The conversation has no reply \`${index}\`.`);
	}
	return message.scores.every(score => isAvailable(score, reply.scores, replies, index));
}

/** `known` holds the digests of the scores that the Store has. */
export function isAvailable(
	{ digest, needsPriorWorkspace }: NeededScore,
	known: ReadonlySet<string>,
	replies: Replies<ReplyFacts>,
	index: number,
) {
	if (digest !== null && known.has(digest)) return true;
	return needsPriorWorkspace
		? replies
				.values()
				.take(index + 1)
				.every(({ local }) => local)
		: replies[index]?.local === true;
}
