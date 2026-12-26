import type { ScorePlan } from '#grading/index.ts';
import type { StoredEntry, StoredEvidence } from '#store/index.ts';
import { withEvidence } from '#suite/keys.ts';

/** One message of the conversation with the scores that its reply needs. */
export interface ScoredMessage {
	readonly scores: ScorePlan;
}

/** The index of the first answered message with a score that this machine neither has nor can compute. */
export function firstUnscored(
	attempt: readonly Pick<StoredEntry, 'evidence' | 'scores'>[],
	messages: readonly ScoredMessage[],
) {
	let earlier: readonly StoredEvidence[] | undefined = [];
	for (const [index, { scores }] of messages.entries()) {
		const entry = attempt[index];
		if (typeof entry === 'undefined') return;
		if (!scores.covers(entry, earlier)) return index;
		earlier = withEvidence(earlier, entry);
	}
}
