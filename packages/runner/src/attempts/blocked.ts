import { stateHolds, type CurrentDigests, type ReusableSession } from '#reuse/index.ts';
import type { BlockedRecord, StoredEntry, StoredEvidence } from '#store/index.ts';
import { withEvidence } from '#suite/keys.ts';

import type { MessageSessions, StoredAttempt } from './link.ts';
import type { ScoredMessage } from './unscored.ts';

/** The conversation as the records of its Blocked Attempts read it. */
interface RecordedConversation {
	readonly messages: readonly ScoredMessage[];
	readonly digests: CurrentDigests;
	readonly records: readonly BlockedRecord[];
}

/**
 * Decides whether a Blocked Attempt still stands for the messages that it missed. An edit that rules
 * out the replies to them rules it out too. So does a new Grader that needs Evidence of another machine.
 * The Attempts that went on would otherwise be the only ones to lose their place.
 */
export class BlockedAttempts {
	readonly #messages: readonly ScoredMessage[];
	readonly #digests: CurrentDigests;
	#records: readonly BlockedRecord[];

	constructor({ messages, digests, records }: RecordedConversation) {
		this.#messages = messages;
		this.#digests = digests;
		this.#records = records;
	}

	reread(records: readonly BlockedRecord[]) {
		this.#records = records;
	}

	/**
	 * The part of an Attempt up to the Session with a valid record. A stricter Grader can block an
	 * Attempt that already answered later messages. A looser one can have let it go on for a while.
	 */
	recorded(
		[first, ...others]: StoredAttempt,
		chains: readonly MessageSessions[],
	): StoredAttempt | undefined {
		let earlier: readonly StoredEvidence[] | undefined = [];
		for (const [index, entry] of [first, ...others].entries()) {
			// Its own scores decide whether a Grader still blocks it.
			if (this.#messages[index]?.scores.covers(entry, earlier) !== true) return;
			if (this.#covers(entry, index, { chains, earlier })) {
				return [first, ...others.slice(0, index)];
			}
			earlier = withEvidence(earlier, entry);
		}
	}

	/** The record that a Blocked Attempt lacks for the current inputs. `reachable` holds their digests. */
	missing(attempt: StoredAttempt, index: number, { chains, reachable }: CurrentConversation) {
		const id = attempt[index]?.id;
		if (typeof id === 'undefined') throw new TypeError(`No Session \`${index}\`.`);

		const scores = this.#missedBy(index).flatMap(({ digests }) => digests.toArray());
		const held = this.#held(id, index, chains).toArray();
		const isCurrent = held.some(({ scores: known }) =>
			scores.every(digest => known.includes(digest)),
		);
		if (isCurrent) return;

		// An edit that no reply has read yet must still rule out the Attempt with the others later.
		const [known] = held;
		const next = attempt[index + 1];
		return {
			session: id,
			state: known?.state ?? next?.state ?? reachable,
			scores,
		} satisfies BlockedRecord;
	}

	add(record: BlockedRecord) {
		this.#records = [...this.#records, record];
	}

	#covers({ id, evidence }: StoredEntry, index: number, { chains, earlier }: Replies) {
		return this.#held(id, index, chains).some(({ scores: known }) => {
			const scores = new Set(known);
			const entry = typeof evidence === 'undefined' ? { scores } : { scores, evidence };
			return this.#missedBy(index).every(plan => plan.covers(entry, earlier));
		});
	}

	/** The records of a Session that no edit of a missed message rules out. */
	#held(session: string, index: number, chains: readonly MessageSessions[]) {
		const missed = chains.slice(index + 1);
		return this.#records
			.values()
			.filter(
				record =>
					record.session === session &&
					missed.every(chain => stateHolds(chain, record.state, this.#digests)),
			);
	}

	#missedBy(index: number) {
		return this.#messages.slice(index + 1).map(({ scores }) => scores);
	}
}

interface Replies {
	readonly chains: readonly MessageSessions[];
	readonly earlier: readonly StoredEvidence[] | undefined;
}

interface CurrentConversation extends Pick<Replies, 'chains'> {
	readonly reachable: ReusableSession['state'];
}
