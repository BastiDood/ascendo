import {
	compareStarts,
	rerunOf,
	reusableSessions,
	type CurrentDigests,
	type Reuse,
	type StoredChain,
} from '#reuse/index.ts';

import { covers, type ConversationFacts, type ReplyFacts } from './facts.ts';
import { lastOf, linkAttempts, type Attempt } from './link.ts';
import { recordedPart } from './records.ts';

export type { Gate, MessageFacts } from './facts.ts';
export { missingRecord } from './records.ts';
export { lastOf, type Attempt, type ConversationFacts };

/** One Run that the caller asks for. */
export type Slot<Reply> = FinishedSlot<Reply> | ContinuedSlot<Reply> | NewSlot;

/** No message must follow. A score can still be missing. */
interface FinishedSlot<Reply> {
	readonly kind: 'finish';
	readonly attempt: Attempt<Reply>;
}

/** This machine sends the next message. */
interface ContinuedSlot<Reply> {
	readonly kind: 'continue';
	readonly attempt: Attempt<Reply>;
}

interface NewSlot {
	readonly kind: 'new';
}

const NEW: NewSlot = { kind: 'new' };

/** Facts that only the Store or a Grader has. */
export interface Question<Reply> {
	readonly kind: 'ask';
	/** The Sessions whose Resume Data decides whether they are resumable. */
	readonly resume: readonly Reply[];
	/** The Attempts whose gates are open questions up to the first one that ends them. */
	readonly follow: readonly Attempt<Reply>[];
}

export interface Decided<Reply> {
	readonly kind: 'decided';
	/** One for each Run that the caller asks for. */
	readonly slots: readonly Slot<Reply>[];
	/** The stored Attempts that already belong to this conversation. */
	readonly held: number;
	/** Why the Case reuses its stored Attempts or runs new Sessions. Only the first decision tells it. */
	readonly reuse: Reuse;
}

/**
 * Picks the Attempts that count for `wanted` Runs and what each Run still needs. It reads nothing and
 * sends nothing. It asks for the facts that it lacks instead.
 *
 * An Attempt counts when it finished exactly this conversation. This machine can also continue the ones
 * that it began. Each Attempt is judged alone. A Blocked one meets the same conditions as one that went
 * on. An edit thus never leaves only the Blocked ones.
 */
export function decide<Reply extends ReplyFacts>(
	facts: ConversationFacts<Reply>,
	wanted: number,
): Question<Reply> | Decided<Reply> {
	const chains = facts.messages.map(({ chain }) => chain);
	const current: StoredSlot<Reply>[] = [];
	const resumable: StoredSlot<Reply>[] = [];
	const resume: Reply[] = [];
	const follow: Attempt<Reply>[] = [];
	const ignored = new Set<IgnoredReason>();
	for (const attempt of reusableAttempts(chains, facts.digests, facts.own)) {
		const worth = worthOf(facts, attempt);
		switch (worth.kind) {
			case 'current':
				current.push(worth.slot);
				break;
			case 'resumable':
				resumable.push(worth.slot);
				break;
			case 'resume':
				resume.push(worth.reply);
				break;
			case 'follow':
				follow.push(worth.attempt);
				break;
			case 'ignored':
				ignored.add(worth.reason);
		}
	}

	if (resume.length > 0 || follow.length > 0) return { kind: 'ask', resume, follow };

	const slots: StoredSlot<Reply>[] = [];
	// Nobody pays for the open messages of another conversation while there are enough of this one.
	for (const slot of Iterator.concat(current, resumable).take(wanted)) {
		if (slot.kind === 'finish') {
			slots.push(slot);
			continue;
		}

		const { attempt } = slot;
		const { standing } = endOf(facts, attempt);
		if (standing === 'unknown') follow.push(attempt);
		slots.push(standing === 'open' ? slot : { kind: 'finish', attempt });
	}

	if (follow.length > 0) return { kind: 'ask', resume, follow };

	const reuse = reuseOf(facts, slots, ignored);

	return {
		kind: 'decided',
		slots: [...slots, ...Array.from({ length: wanted - slots.length }, () => NEW)],
		held: current.length,
		reuse,
	};
}

type StoredSlot<Reply> = FinishedSlot<Reply> | ContinuedSlot<Reply>;

/** Why this machine cannot count an Attempt: a score that it cannot compute or a message that it cannot send. */
type IgnoredReason = 'unscored' | 'stranded';

/** What a stored Attempt is worth on this machine. */
type Worth<Reply> =
	| CurrentWorth<Reply>
	| ResumableWorth<Reply>
	| ResumeQuestion<Reply>
	| FollowQuestion<Reply>
	| Ignored;

/** It belongs to exactly this conversation. A looser Grader can still let it go on. */
interface CurrentWorth<Reply> {
	readonly kind: 'current';
	readonly slot: StoredSlot<Reply>;
}

/** It began on this machine. An edit or a stop left a message open. */
interface ResumableWorth<Reply> {
	readonly kind: 'resumable';
	readonly slot: ContinuedSlot<Reply>;
}

interface ResumeQuestion<Reply> {
	readonly kind: 'resume';
	readonly reply: Reply;
}

interface FollowQuestion<Reply> {
	readonly kind: 'follow';
	readonly attempt: Attempt<Reply>;
}

interface Ignored {
	readonly kind: 'ignored';
	readonly reason: IgnoredReason;
}

function worthOf<Reply extends ReplyFacts>(
	facts: ConversationFacts<Reply>,
	attempt: Attempt<Reply>,
): Worth<Reply> {
	const { messages, own, resumable } = facts;
	const last = lastOf(attempt);
	const recorded = own.has(last.id) ? attempt : recordedPart(facts, attempt);
	if (!attempt.every((_, index) => covers(messages, attempt, index))) {
		// The replies after a block need no score when the Attempt also counts without them.
		return typeof recorded === 'undefined'
			? { kind: 'ignored', reason: 'unscored' }
			: endedWorth(facts, { attempt, followed: recorded, reason: 'unscored' });
	}

	if (attempt.length === messages.length) {
		return { kind: 'current', slot: { kind: 'finish', attempt } };
	}

	const isResumable = last.completed && last.local ? resumable.get(last.id) : false;
	if (typeof isResumable === 'undefined') return { kind: 'resume', reply: last };

	const isCurrent = typeof recorded !== 'undefined';

	if (isResumable) {
		return { kind: isCurrent ? 'current' : 'resumable', slot: { kind: 'continue', attempt } };
	}
	return isCurrent
		? endedWorth(facts, { attempt, followed: attempt, reason: 'stranded' })
		: { kind: 'ignored', reason: 'stranded' };
}

interface EndedAttempt<Reply> extends Pick<FinishedSlot<Reply>, 'attempt'> {
	/** The part that can hold the reply that ended it. */
	readonly followed: Attempt<Reply>;
	readonly reason: IgnoredReason;
}

/** An Attempt that cannot go on counts only when one of its replies ended it. */
function endedWorth<Reply extends ReplyFacts>(
	facts: ConversationFacts<Reply>,
	{ attempt, followed, reason }: EndedAttempt<Reply>,
): Worth<Reply> {
	const { standing } = endOf(facts, followed);
	switch (standing) {
		case 'unknown':
			return { kind: 'follow', attempt: followed };
		case 'open':
			return { kind: 'ignored', reason };
		case 'completed':
		case 'blocked':
		case 'errored':
			return { kind: 'current', slot: { kind: 'finish', attempt } };
	}
}

/**
 * The stored Attempts whose replies hold for the current inputs. `own` holds the IDs of the Sessions
 * that this Invocation ran.
 */
export function reusableAttempts<Reply extends ReplyFacts>(
	chains: readonly StoredChain<Reply>[],
	digests: CurrentDigests,
	own: ReadonlySet<string> = new Set<string>(),
) {
	return linkAttempts(
		chains.map(chain =>
			[
				...reusableSessions(chain, digests),
				// Only a later Invocation sends the message of an errored Session again.
				...chain.sessions.filter(({ id, completed }) => !completed && own.has(id)),
			].sort(compareStarts),
		),
	);
}

/** Where a reply leaves its Attempt. Only an `open` one gets another message. */
export type Standing = 'open' | FinalStanding;
export type FinalStanding = 'completed' | 'blocked' | 'errored';

interface End {
	/** `unknown` until the gate of the reply is. */
	readonly standing: Standing | 'unknown';
	/** The reply that ends the Attempt or else the last one. */
	readonly index: number;
}

/** Follows an Attempt to the first reply that ends it. */
export function endOf<Reply extends ReplyFacts>(
	{ messages, gates }: Pick<ConversationFacts<Reply>, 'messages' | 'gates'>,
	attempt: Attempt<Reply>,
): End {
	for (const [index, { id, completed }] of attempt.entries()) {
		// An errored Session has no reply to check.
		if (!completed) return { standing: 'errored', index };
		// The Graders of the last message score the Run.
		if (index === messages.length - 1) return { standing: 'completed', index };
		if (messages[index]?.scores.length === 0) continue;

		const gate = gates.get(id);
		if (gate !== 'open') return { standing: gate ?? 'unknown', index };
	}
	return { standing: 'open', index: attempt.length - 1 };
}

// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- the report owns the closed set of reasons
function reuseOf<Reply extends ReplyFacts>(
	{ messages, digests }: ConversationFacts<Reply>,
	slots: readonly StoredSlot<Reply>[],
	ignored: ReadonlySet<IgnoredReason>,
): Reuse {
	if (slots.length === 0) {
		// A missing score explains more than a missing message.
		if (ignored.has('unscored')) return { type: 'unscored' };
		if (ignored.has('stranded')) return { type: 'stranded' };
	}

	const open = slots.reduce<number[]>((lengths, slot) => {
		if (slot.kind === 'continue') lengths.push(slot.attempt.length);
		return lengths;
	}, []);
	if (open.length === 0 && slots.length > 0) return { type: 'reused' };

	// The first message without a reusable Session explains the new ones.
	const next = messages[Math.max(0, ...open)];
	if (typeof next === 'undefined') throw new TypeError('An open Attempt has no next message.');

	// These Attempts never sent the message although others did.
	const { length: answered } = reusableSessions(next.chain, digests);
	return answered > 0 ? { type: 'reused' } : rerunOf(next.chain, digests);
}
