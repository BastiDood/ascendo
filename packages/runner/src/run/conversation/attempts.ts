import type { NonEmptyTuple } from 'type-fest';

/** A stored Session as the links between the messages of an Attempt read it. */
export interface LinkedSession {
	readonly id: string;
	/** The Session that answered the message before. */
	readonly session: { readonly continues?: string };
}

/** The Sessions of one Attempt in the order of its messages. A failure can end it early. */
export type Attempt<Session> = NonEmptyTuple<Session>;

/**
 * The Attempts that the Sessions of each message form. Every Attempt begins with a Session of its own.
 * Two Attempts thus never share a reply. An edit can leave several continuations of one Session. The
 * longest one counts and then the earliest one. The Sessions of each message are in the order of
 * their start. The Attempts keep the order of their first Session. The outcome of a later message
 * thus never decides which Attempts count.
 */
export function linkAttempts<Session extends LinkedSession>([
	first = [],
	...later
]: readonly (readonly Session[])[]) {
	/** What follows each Session, from the next message to the last one. */
	const continuations = new Map<string, Attempt<Session>>();
	// A Session needs the ones after it. The last message thus goes first.
	for (const sessions of later.reverse()) {
		for (const session of sessions) {
			const { continues } = session.session;
			if (typeof continues === 'undefined') continue;

			const attempt = attemptFrom(session);
			const known = continuations.get(continues);
			if (typeof known === 'undefined' || known.length < attempt.length) {
				continuations.set(continues, attempt);
			}
		}
	}
	return first.map(session => attemptFrom(session));

	function attemptFrom(session: Session): Attempt<Session> {
		const following = continuations.get(session.id);
		return typeof following === 'undefined' ? [session] : [session, ...following];
	}
}

export function lastOf<Item>([first, ...rest]: Attempt<Item>) {
	return rest.at(-1) ?? first;
}

/** What this machine can do with a stored Attempt. */
export type AttemptState =
	/** It ended or its next message can follow. */
	| 'usable'
	/** This machine cannot send its next message. */
	| 'stranded'
	/** This machine cannot compute a score that it needs. */
	| 'unscored';

/** What the run answers with its Graders and the listing answers from the Store alone. */
export interface AttemptFacts<Item> {
	readonly canScore: (attempt: Item) => boolean;
	readonly canResume: (attempt: Item) => Promise<boolean>;
	/** No message follows the last one. A Grader blocked it or its Session errored. */
	readonly hasEnded: (attempt: Item) => Promise<boolean>;
}

export interface Selection<Item> {
	readonly kept: readonly Item[];
	/** Why this machine leaves out a stored Attempt. */
	readonly lacks?: Exclude<AttemptState, 'usable'>;
}

/**
 * The stored Attempts that count on this machine. In a conversation, a blocked Attempt needs less than
 * one that went on. Leaving out only what this machine cannot use would favor the blocked ones. One
 * such Attempt thus sets all of them aside. A single message has no such difference.
 */
export async function selectAttempts<Item extends Attempt<unknown>>(
	attempts: Iterable<Item>,
	length: number,
	facts: AttemptFacts<Item>,
): Promise<Selection<Item>> {
	const kept: Item[] = [];
	let lacks: Selection<Item>['lacks'];
	for (const attempt of attempts) {
		// oxlint-disable-next-line no-await-in-loop -- one unusable Attempt ends the search
		const state = await stateOf(attempt, length, facts);
		if (state === 'usable') {
			kept.push(attempt);
			continue;
		}

		lacks = state;
		if (length > 1) return { kept: [], lacks };
	}
	return typeof lacks === 'undefined' ? { kept } : { kept, lacks };
}

/** Votes can decide whether an Attempt ended. Only one that cannot go on needs to know. */
export async function stateOf<Item extends Attempt<unknown>>(
	attempt: Item,
	length: number,
	facts: AttemptFacts<Item>,
): Promise<AttemptState> {
	if (!facts.canScore(attempt)) return 'unscored';

	if (attempt.length === length) return 'usable';

	const canGoOn = await facts.canResume(attempt);
	if (canGoOn) return 'usable';

	const isFinal = await facts.hasEnded(attempt);
	return isFinal ? 'usable' : 'stranded';
}

/** Another message must follow before the Attempt ends. */
export async function isOpen<Item extends Attempt<unknown>>(
	attempt: Item,
	length: number,
	{ hasEnded }: Pick<AttemptFacts<Item>, 'hasEnded'>,
) {
	if (attempt.length === length) return false;

	const isFinal = await hasEnded(attempt);
	return !isFinal;
}
