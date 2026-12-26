import type { NonEmptyTuple, Writable } from 'type-fest';

import type { StoredChain } from '#reuse/index.ts';
import type { StoredEntry } from '#store/index.ts';

/** A stored Session as the links between the messages of an Attempt read it. */
export interface LinkedSession {
	readonly id: string;
	/** The Session that answered the message before. */
	readonly session: { readonly continues?: string };
}

/** The Sessions of one Attempt in the order of its messages. A failure can end it early. */
export type Attempt<Session> = NonEmptyTuple<Session>;
export type StoredAttempt = Attempt<StoredEntry>;

/** What one message of the conversation has in the Store. */
export type MessageSessions = StoredChain<StoredEntry>;

/**
 * The Attempts that the Sessions of each message form. Every Attempt begins with a Session of its own.
 * Two Attempts thus never share a reply. Two Git branches of one Store can continue the same Session.
 * The earliest continuation counts even when the other one got further. A blocked Attempt is always the
 * shorter one.
 * The Sessions of each message are in the order of their start. The Attempts keep the order of their
 * first Session.
 */
export function linkAttempts<Session extends LinkedSession>([
	first = [],
	...later
]: readonly (readonly Session[])[]) {
	const next = new Map<string, Session>();
	for (const session of later.flat()) {
		const { continues } = session.session;
		if (typeof continues !== 'undefined') next.getOrInsert(continues, session);
	}

	return first.map(session => {
		const attempt: Writable<Attempt<Session>> = [session];
		let following = next.get(session.id);
		while (typeof following !== 'undefined') {
			attempt.push(following);
			following = next.get(following.id);
		}
		return attempt satisfies Attempt<Session>;
	});
}

export function lastOf<Item>([first, ...rest]: Attempt<Item>) {
	return rest.at(-1) ?? first;
}
