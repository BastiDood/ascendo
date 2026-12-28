import { stateHolds } from '#reuse/index.ts';

import {
	covers,
	isAvailable,
	type BlockedFacts,
	type CaseFacts,
	type ReplyFacts,
} from './facts.ts';
import type { Replies } from './link.ts';

/**
 * The part of an Attempt up to the Session with a valid record. A stricter Grader can block an Attempt
 * that already answered later messages. A looser one can have let it go on for a while. An edit that
 * rules out the replies to the missed messages rules out the record too. So does a new Grader that needs
 * Evidence of another machine. The Attempts that went on would otherwise be the only ones to lose
 * their place.
 */
export function recordedPart<Reply extends ReplyFacts>(
	facts: CaseFacts<Reply>,
	replies: Replies<Reply>,
): Replies<Reply> | undefined {
	const [first, ...others] = replies;
	for (const [index, { id }] of replies.entries()) {
		// Its own scores decide whether a Grader still blocks it.
		if (!covers(facts.messages, replies, index)) return;

		const missed = missedScores(facts, index);
		const isRecorded = heldRecords(facts, id, index).some(({ scores }) => {
			const known = new Set(scores);
			return missed.every(score => isAvailable(score, known, replies, index));
		});
		if (isRecorded) return [first, ...others.slice(0, index)];
	}
}

/**
 * The record that an Attempt lacks after a Grader blocked its reply `index`. Another machine cannot
 * continue it. The record tells that machine that the Attempt belongs to this conversation.
 */
export function missingRecord<Reply extends ReplyFacts>(
	facts: CaseFacts<Reply>,
	replies: Replies<Reply>,
	index: number,
) {
	const id = replies[index]?.id;
	if (typeof id === 'undefined') throw new TypeError(`No Session \`${index}\`.`);

	const scores = missedScores(facts, index).reduce<string[]>((digests, { digest }) => {
		if (digest !== null) digests.push(digest);
		return digests;
	}, []);
	const held = heldRecords(facts, id, index).toArray();
	const isCurrent = held.some(({ scores: known }) =>
		scores.every(digest => known.includes(digest)),
	);
	if (isCurrent) return;

	// An edit that no reply has read yet must still rule out the Attempt with the others later.
	const [known] = held;
	const next = replies[index + 1];
	return {
		session: id,
		state: known?.state ?? next?.state ?? Object.fromEntries(facts.digests),
		scores,
	} satisfies BlockedFacts;
}

/** The records of a Session that no edit of a missed message rules out. */
function heldRecords<Reply extends ReplyFacts>(
	{ messages, blocked, digests }: Pick<CaseFacts<Reply>, 'messages' | 'blocked' | 'digests'>,
	session: string,
	index: number,
) {
	const missed = messages.slice(index + 1);
	return blocked
		.values()
		.filter(
			record =>
				record.session === session &&
				missed.every(({ chain }) => stateHolds(chain, record.state, digests)),
		);
}

function missedScores<Reply extends ReplyFacts>(
	{ messages }: Pick<CaseFacts<Reply>, 'messages'>,
	index: number,
) {
	return messages.slice(index + 1).flatMap(({ scores }) => scores);
}
