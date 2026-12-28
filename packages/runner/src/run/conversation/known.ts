import type { NonEmptyTuple, Writable } from 'type-fest';

import {
	messageFacts,
	reusableAttempts,
	type ConversationFacts,
	type Gate,
} from '#attempts/index.ts';
import type { MessageScores } from '#grading/index.ts';
import type { StoredMessage, StoredReply } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

export type Facts = ConversationFacts<StoredReply>;

interface Known {
	readonly planned: PlannedConversation;
	/** The scores that each message needs by its index. */
	readonly scores: Readonly<NonEmptyTuple<MessageScores>>;
	/** Where each checked reply leaves its Attempt by the ID of its Session. */
	readonly gates: ReadonlyMap<string, Gate>;
	/** Whether this machine can continue each Session. */
	readonly resumable: ReadonlyMap<string, boolean>;
}

/** The replies of one conversation that this Invocation knows: the stored ones and its own. */
export class KnownReplies {
	/** The Sessions that this Invocation ran. An errored one that is missing here would run again forever. */
	readonly own: ReadonlySet<string>;
	readonly #own = new Set<string>();
	readonly #known: Known;
	/** One entry per message. A decision reads them often. The scan for deleted files is slow. */
	#messages: Facts['messages'];
	/** The Attempts that the messages link. The empty Store has none. */
	#attempts: Facts['attempts'] = [];

	constructor(known: Known) {
		this.own = this.#own;
		this.#known = known;
		this.#messages = this.#factsOf([]);
	}

	/** Everything that the Store holds. It has the Sessions of this Invocation too. */
	replace(stored: readonly StoredMessage[]) {
		this.#hold(this.#factsOf(stored));
	}

	/** The next decision counts the Session. */
	add(index: number, reply: StoredReply) {
		const messages: Writable<Facts['messages']> = [...this.#messages];
		const message = messages[index];
		if (typeof message === 'undefined') throw new TypeError(`No message \`${index}\`.`);

		const { sessions, reached, broken } = message.chain;
		// The state of the Session holds only what the current plugins have. It names no deleted file.
		messages[index] = {
			...message,
			chain: { sessions: [...sessions, reply], reached, broken },
		};
		this.#own.add(reply.id);
		this.#hold(messages);
	}

	get facts() {
		const { planned, gates, resumable } = this.#known;
		return {
			messages: this.#messages,
			attempts: this.#attempts,
			digests: planned.digests,
			gates,
			resumable,
			own: this.#own,
		} satisfies Facts;
	}

	#hold(messages: Facts['messages']) {
		this.#messages = messages;
		this.#attempts = reusableAttempts(messages, this.#known.planned.digests, this.#own);
	}

	#factsOf(stored: readonly StoredMessage[]): Facts['messages'] {
		const {
			planned,
			scores: [first, ...others],
		} = this.#known;
		return [factsAt(first, 0), ...others.map((needed, index) => factsAt(needed, index + 1))];

		function factsAt(needed: MessageScores, index: number) {
			return messageFacts<StoredReply>(
				messageAt(planned, index),
				needed,
				stored[index] ?? NOTHING_STORED,
				planned.digests,
			);
		}
	}
}

/** What a Run of the Case at `index` evaluates. */
export function subjectAt(planned: PlannedConversation, index: number) {
	const { case: subject } = messageAt(planned, index);
	return { case: subject, condition: planned.condition };
}

export function messageAt({ messages }: Pick<PlannedConversation, 'messages'>, index: number) {
	const message = messages[index];
	if (typeof message === 'undefined') throw new TypeError(`No message \`${index}\`.`);
	return message;
}

/** A stop can come before the first read. */
const NOTHING_STORED: StoredMessage = {
	chain: { sessions: [], reached: new Set<string>(), broken: [] },
	blocked: [],
};
