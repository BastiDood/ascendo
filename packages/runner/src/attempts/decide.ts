import type { NonEmptyTuple } from 'type-fest';

import {
	compareStarts,
	rerunOf,
	reusableSessions,
	type CurrentDigests,
	type Reuse,
	type StoredChain,
} from '#reuse/index.ts';

import {
	caseFacts,
	covers,
	type CaseFacts,
	type ConversationFacts,
	type ReplyFacts,
} from './facts.ts';
import { lastOf, linkAttempts, repliesTo, type Attempt, type Replies } from './link.ts';
import { recordedPart } from './records.ts';
import type { Request } from './requests.ts';

/** The stored Attempts that serve one request in their order. New ones take the other places. */
export interface Chosen<Reply, Wanted = Request> {
	readonly request: Wanted;
	readonly attempts: readonly Attempt<Reply>[];
}

/** Facts that only the Store or a Grader has. */
export interface Question<Reply, Wanted = Request> {
	readonly kind: 'ask';
	/** Those that count unless an answer rules one out. */
	readonly chosen: readonly Chosen<Reply, Wanted>[];
	/** The Sessions whose Resume Data decides whether they are resumable. */
	readonly resume: Iterable<Reply>;
	/** The replies whose gates are open questions up to the first one that ends its Attempt. */
	readonly follow: Iterable<CaseReplies<Reply>>;
}

/** The replies of one Attempt on the way to the message of a Case. */
export interface CaseReplies<Reply> {
	/** The index of the message of the Case. */
	readonly case: number;
	readonly replies: Replies<Reply>;
}

export interface Decided<Reply, Wanted = Request> {
	readonly kind: 'decided';
	readonly chosen: readonly Chosen<Reply, Wanted>[];
	/** Why each Case reuses its stored Attempts or runs new Sessions by the index of its message. */
	readonly reuse: ReadonlyMap<number, Reuse>;
}

/**
 * Picks the stored Attempts that count for each request. It reads nothing and sends nothing. It asks for
 * the facts that it lacks instead.
 *
 * An Attempt counts for a Role when it finished every Case of the Role or when this machine can continue
 * it. The Attempts keep the order of their first Session whatever they lack. The Role reads them in this
 * order and stops at its first Verdict. Any other order could follow the scores.
 */
export function decide<
	Reply extends ReplyFacts,
	Wanted extends Pick<Request, 'cases' | 'attempts'> = Request,
>(
	facts: ConversationFacts<Reply>,
	requests: readonly Wanted[],
): Question<Reply, Wanted> | Decided<Reply, Wanted> {
	const resume = new Set<Reply>();
	const follow: CaseReplies<Reply>[] = [];
	const reuse = new Map<number, Reuse>();
	const chosen = requests.map((request): Chosen<Reply, Wanted> => {
		const { cases, attempts } = request;
		const views = cases.map(index => [index, caseFacts(facts, index)] as const);
		const ignored = new Map<number, Set<IgnoredReason>>();
		const counted: Attempt<Reply>[] = [];
		for (const attempt of facts.attempts) {
			// Nobody pays for a Grader of an Attempt that no Verdict reads.
			if (counted.length === attempts) break;

			let counts = true;
			const resumed: Reply[] = [];
			const followed: CaseReplies<Reply>[] = [];
			for (const [index, view] of views) {
				const worth = worthOf(view, repliesTo(attempt, view.path));
				switch (worth.kind) {
					case 'usable':
						break;
					case 'resume':
						resumed.push(worth.reply);
						break;
					case 'follow':
						followed.push({ case: index, replies: worth.replies });
						break;
					case 'ignored':
						counts = false;
						ignored
							.getOrInsertComputed(index, () => new Set<IgnoredReason>())
							.add(worth.reason);
				}
			}

			// An answer about an Attempt that another Case rules out would change nothing.
			if (!counts) continue;

			counted.push(attempt);
			follow.push(...followed);
			for (const reply of resumed) resume.add(reply);
		}

		// A Case can rule out every Attempt for the others. Its reason explains their new Sessions too.
		const [others] = ignored.values();
		for (const [index, view] of views) {
			reuse.set(index, reuseOf(view, counted, ignored.get(index) ?? others));
		}
		return { request, attempts: counted };
	});

	return resume.size > 0 || follow.length > 0
		? { kind: 'ask', chosen, resume, follow }
		: { kind: 'decided', chosen, reuse };
}

/**
 * The stored Attempts whose replies hold for the current inputs. `own` holds the IDs of the Sessions
 * that this Invocation ran.
 */
export function reusableAttempts<Reply extends ReplyFacts>(
	messages: readonly ReusableMessage<Reply>[],
	digests: CurrentDigests,
	own: ReadonlySet<string> = new Set<string>(),
) {
	const kept = erroredReplies(messages, own);
	return linkAttempts<Reply>(
		messages.values().map(({ path, chain }) => {
			const sessions = new Set(reusableSessions(chain, digests));
			for (const session of chain.sessions) if (kept.has(session.id)) sessions.add(session);
			return { path, sessions: sessions.values().toArray().sort(compareStarts) };
		}),
	);
}

/**
 * The errored Sessions of this Invocation with the replies before them. Only a later Invocation sends
 * their messages again. An edit can rule out one of these replies in the meantime. The report would
 * otherwise lose the error.
 */
function erroredReplies(
	messages: readonly ReusableMessage<ReplyFacts>[],
	own: ReadonlySet<string>,
) {
	const kept = new Set<string>();
	// A message comes after the one that it follows.
	for (const { chain } of messages.toReversed()) {
		for (const { id, completed, session } of chain.sessions) {
			if (!kept.has(id) && (completed || !own.has(id))) continue;

			kept.add(id);
			if (typeof session.continues !== 'undefined') kept.add(session.continues);
		}
	}
	return kept;
}

function worthOf<Reply extends ReplyFacts>(
	facts: CaseFacts<Reply>,
	replies: Replies<Reply>,
): Worth<Reply> {
	const { messages, own, resumable } = facts;
	const last = lastOf(replies);
	const recorded = own.has(last.id) ? replies : recordedPart(facts, replies);
	if (!replies.every((_, index) => covers(messages, replies, index))) {
		// The replies after a block need no score when the Attempt also counts without them.
		return typeof recorded === 'undefined'
			? { kind: 'ignored', reason: 'unscored' }
			: endedWorth(facts, recorded, 'unscored');
	}

	if (replies.length === messages.length) return { kind: 'usable' };

	const isResumable = last.completed && last.local ? resumable.get(last.id) : false;
	if (typeof isResumable === 'undefined') return { kind: 'resume', reply: last };
	if (isResumable) return { kind: 'usable' };
	return typeof recorded === 'undefined'
		? { kind: 'ignored', reason: 'stranded' }
		: endedWorth(facts, replies, 'stranded');
}

/** An Attempt that cannot go on counts only when one of its replies ended it. */
function endedWorth<Reply extends ReplyFacts>(
	facts: CaseFacts<Reply>,
	replies: Replies<Reply>,
	reason: IgnoredReason,
): Worth<Reply> {
	const { standing } = endOf(facts, replies);
	switch (standing) {
		case 'unknown':
			return { kind: 'follow', replies };
		case 'open':
			return { kind: 'ignored', reason };
		case 'completed':
		case 'blocked':
		case 'unscored':
		case 'errored':
			return { kind: 'usable' };
	}
}

// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- the report owns the closed set of reasons
function reuseOf<Reply extends ReplyFacts>(
	facts: CaseFacts<Reply>,
	attempts: readonly Attempt<Reply>[],
	ignored: ReadonlySet<IgnoredReason> | undefined,
): Reuse {
	const { messages, digests, path } = facts;

	if (attempts.length === 0 && typeof ignored !== 'undefined') {
		// A missing score explains more than a missing message.
		return { type: ignored.has('unscored') ? 'unscored' : 'stranded' };
	}

	let furthest = 0;
	let isOpen = attempts.length === 0;
	for (const attempt of attempts) {
		const replies = repliesTo(attempt, path);
		if (replies.length === messages.length || hasEnded(endOf(facts, replies))) continue;

		isOpen = true;
		furthest = Math.max(furthest, replies.length);
	}

	if (!isOpen) return { type: 'reused' };

	// The first message without a reusable Session explains the new ones.
	const next = messages[furthest];
	if (typeof next === 'undefined') throw new TypeError('An open Attempt has no next message.');

	// These Attempts never sent the message although others did.
	const { length: answered } = reusableSessions(next.chain, digests);
	return answered > 0 ? { type: 'reused' } : rerunOf(next.chain, digests);
}

function hasEnded({ standing }: Pick<End<unknown>, 'standing'>) {
	switch (standing) {
		case 'completed':
		case 'blocked':
		case 'unscored':
		case 'errored':
			return true;
		case 'open':
		case 'unknown':
			return false;
	}
}

/** Follows the replies on the way to a Case up to the first one that ends the Attempt. */
export function endOf<Reply extends ReplyFacts>(
	{ messages, gates }: Pick<CaseFacts<Reply>, 'messages' | 'gates'>,
	replies: Replies<Reply>,
): End<Reply> {
	const [first, ...others] = replies;
	for (const [index, { id, completed }] of replies.entries()) {
		const reached = [first, ...others.slice(0, index)] as const;

		// An errored Session has no reply to check.
		if (!completed) return { standing: 'errored', replies: reached };
		// The Graders of the last message score the Run.
		if (index === messages.length - 1) return { standing: 'completed', replies: reached };
		if (messages[index]?.scores.length === 0) continue;

		const gate = gates.get(id);
		if (typeof gate === 'object') return { standing: 'unscored', replies: reached };
		if (gate !== 'open') return { standing: gate ?? 'unknown', replies: reached };
	}
	return { standing: 'open', replies };
}

/** Why this machine cannot count an Attempt: a score that it cannot compute or a message that it cannot send. */
type IgnoredReason = 'unscored' | 'stranded';

/** What a stored Attempt is worth to one Case on this machine. */
type Worth<Reply> = Usable | ResumeQuestion<Reply> | FollowQuestion<Reply> | Ignored;

interface Usable {
	readonly kind: 'usable';
}

interface ResumeQuestion<Reply> {
	readonly kind: 'resume';
	readonly reply: Reply;
}

interface FollowQuestion<Reply> {
	readonly kind: 'follow';
	readonly replies: Replies<Reply>;
}

interface Ignored {
	readonly kind: 'ignored';
	readonly reason: IgnoredReason;
}
/** One message of a conversation with what the Store holds of its chain. */
interface ReusableMessage<Reply extends ReplyFacts> {
	readonly path: Readonly<NonEmptyTuple<number>>;
	readonly chain: StoredChain<Reply>;
}

/** Where a reply leaves its Attempt. Only an `open` one gets another message. */
export type Standing = 'open' | 'unscored' | FinalStanding;

export type FinalStanding = 'completed' | 'blocked' | 'errored';

interface End<Reply> {
	/** `unknown` until the gate of the last reply is. */
	readonly standing: Standing | 'unknown';
	/** Those up to the one that ends the Attempt or whose gate is unknown. All of them otherwise. */
	readonly replies: Replies<Reply>;
}
