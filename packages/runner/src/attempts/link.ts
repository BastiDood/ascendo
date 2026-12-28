import type { NonEmptyTuple, Writable } from 'type-fest';

/** A stored Session as the links between the messages of an Attempt read it. */
export interface LinkedSession {
	readonly id: string;
	/** The Session that answered the message before. */
	readonly session: { readonly continues?: string };
}

/** The Sessions of one message in the order of their start. */
interface LinkedMessage<Session> {
	/** The indexes of the messages from the first one to this one. */
	readonly path: Readonly<NonEmptyTuple<number>>;
	readonly sessions: Iterable<Session>;
}

/** The replies of one Attempt by the index of their message. It can lack any message besides the first. */
export type Attempt<Session> = ReadonlyMap<number, Session>;

/** The replies of one Attempt on the way to one message. A failure can end them early. */
export type Replies<Session> = Readonly<NonEmptyTuple<Session>>;

/**
 * The Attempts that the Sessions of a conversation form. Every Attempt begins with a Session of its own.
 * Two Attempts thus never share a reply. Two Git branches of one Store can continue the same Session.
 * The earliest continuation counts even when the other one got further. A blocked Attempt is always the
 * shorter one.
 * A message comes after the one that it follows. The Attempts keep the order of their first Session.
 */
export function linkAttempts<Session extends LinkedSession>(
	messages: Iterable<LinkedMessage<Session>>,
) {
	const attempts: Attempt<Session>[] = [];
	const holders = new Map<string, Map<number, Session>>();
	for (const { path, sessions } of messages) {
		const index = lastOf(path);
		const isFirst = path.length === 1;
		for (const session of sessions) {
			const { continues } = session.session;

			if (isFirst) {
				const attempt = new Map([[index, session]]);
				attempts.push(attempt);
				holders.set(session.id, attempt);
			} else if (typeof continues !== 'undefined') {
				const attempt = holders.get(continues);
				if (typeof attempt === 'undefined' || attempt.has(index)) continue;
				attempt.set(index, session);
				holders.set(session.id, attempt);
			}
		}
	}
	return attempts;
}

/** The replies of an Attempt on the way to the last message of `path` up to the first one that is missing. */
export function repliesTo<Session>(
	attempt: Attempt<Session>,
	[origin, ...others]: Readonly<NonEmptyTuple<number>>,
) {
	const first = attempt.get(origin);
	if (typeof first === 'undefined') throw new TypeError('An Attempt has no first reply.');

	const replies: Writable<NonEmptyTuple<Session>> = [first];
	for (const index of others) {
		const reply = attempt.get(index);
		if (typeof reply === 'undefined') break;
		replies.push(reply);
	}
	return replies satisfies Replies<Session>;
}

export function lastOf<Item>([first, ...rest]: Readonly<NonEmptyTuple<Item>>) {
	return rest.at(-1) ?? first;
}
