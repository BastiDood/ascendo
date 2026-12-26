import type { Attempt } from './link.ts';

/** What the run answers with its Graders and the listing answers from the Store alone. */
export interface AttemptFacts<Item, Resume> {
	/** The index of the first reply with a score that this machine neither has nor can compute. */
	readonly firstUnscored: (attempt: Item) => number | undefined;
	/** The part of the Attempt that was Blocked in exactly this conversation or that this Invocation ran. */
	readonly recorded: (attempt: Item) => Item | undefined;
	/** What the next message needs. Absent when another machine began the Attempt. */
	readonly resumeOf: (attempt: Item) => Promise<Resume | undefined>;
	/** No message follows the last one. A Grader blocked it or its Session errored. */
	readonly hasEnded: (attempt: Item) => Promise<boolean>;
}

/** No message must follow. */
export interface FinishedAttempt<Item> {
	readonly attempt: Item;
	readonly resume?: never;
}

/** A message can follow. A Grader can still have blocked the last one. */
export interface ResumableAttempt<Item, Resume> {
	readonly attempt: Item;
	readonly resume: Resume;
}

/** The stored Attempts of a Case by what they are worth on this machine. */
export interface Selection<Item, Resume> {
	/** They belong to exactly this conversation. A looser Grader can still let one of them go on. */
	readonly current: readonly (FinishedAttempt<Item> | ResumableAttempt<Item, Resume>)[];
	/** They began on this machine. It can send the messages that an edit or a stop left open. */
	readonly resumable: readonly ResumableAttempt<Item, Resume>[];
	/** They need a message that this machine cannot send. They do not count. */
	readonly stranded: readonly Item[];
	/** They need a score that this machine cannot compute. They do not count. */
	readonly unscored: readonly Item[];
}

/**
 * An Attempt counts when it finished exactly this conversation. This machine can also continue the ones
 * that it began. Each Attempt is judged alone. A Blocked Attempt meets the same conditions as one that
 * went on. An edit thus never leaves only the Blocked ones.
 */
export async function selectAttempts<Item extends Attempt<unknown>, Resume>(
	attempts: readonly Item[],
	length: number,
	facts: AttemptFacts<Item, Resume>,
) {
	const parts = await Promise.all(
		attempts.map(async attempt => await judge(attempt, length, facts)),
	);
	return {
		current: parts.flatMap(({ current = [] }) => current),
		resumable: parts.flatMap(({ resumable = [] }) => resumable),
		stranded: parts.flatMap(({ stranded = [] }) => stranded),
		unscored: parts.flatMap(({ unscored = [] }) => unscored),
	} satisfies Selection<Item, Resume>;
}

/** The selection of one Attempt. */
async function judge<Item extends Attempt<unknown>, Resume>(
	attempt: Item,
	length: number,
	facts: AttemptFacts<Item, Resume>,
): Promise<Partial<Selection<Item, Resume>>> {
	const recorded = facts.recorded(attempt);

	if (typeof facts.firstUnscored(attempt) !== 'undefined') {
		if (typeof recorded === 'undefined') return { unscored: [attempt] };

		// The replies after a block need no score when the Attempt also counts without them.
		const isBlocked = await facts.hasEnded(recorded);
		return isBlocked ? { current: [{ attempt }] } : { unscored: [attempt] };
	}
	if (attempt.length === length) return { current: [{ attempt }] };

	const resume = await facts.resumeOf(attempt);
	if (typeof resume !== 'undefined') {
		const open = { attempt, resume };
		return typeof recorded === 'undefined' ? { resumable: [open] } : { current: [open] };
	}
	if (typeof recorded === 'undefined') return { stranded: [attempt] };

	// Votes can decide whether it ended. Only one that cannot go on needs to know here.
	const hasEnded = await facts.hasEnded(attempt);
	return hasEnded ? { current: [{ attempt }] } : { stranded: [attempt] };
}
