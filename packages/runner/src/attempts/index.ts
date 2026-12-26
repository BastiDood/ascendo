import {
	compareStarts,
	rerunOf,
	reusableSessions,
	type CurrentDigests,
	type ReusableSession,
	type Reuse,
} from '#reuse/index.ts';
import type { BlockedRecord, StoredEntry } from '#store/index.ts';

import { BlockedAttempts } from './blocked.ts';
import { lastOf, linkAttempts, type MessageSessions, type StoredAttempt } from './link.ts';
import {
	selectAttempts,
	type AttemptFacts,
	type FinishedAttempt,
	type ResumableAttempt,
} from './select.ts';
import { firstUnscored, type ScoredMessage } from './unscored.ts';

export type { Attempt } from './link.ts';
export { lastOf, type MessageSessions, type StoredAttempt };
export type { Selection } from './select.ts';
export type { FinishedAttempt, ResumableAttempt };

/** What the Store has of one conversation. */
interface StoredConversation {
	readonly chains: readonly MessageSessions[];
	/** The records of its Blocked Attempts. */
	readonly blocked: readonly BlockedRecord[];
}

interface CurrentConversation extends StoredConversation {
	readonly messages: readonly ScoredMessage[];
	readonly digests: CurrentDigests;
}

/** The Resume Data and the Graders differ between a run and the listing. */
type AttemptReader<Resume> = Pick<AttemptFacts<StoredAttempt, Resume>, 'resumeOf' | 'hasEnded'>;

type OpenOrFinished = FinishedAttempt<StoredAttempt> | ResumableAttempt<StoredAttempt, unknown>;

/** The Attempts of one conversation in the Store with the ones that this Invocation adds. */
export class StoredAttempts {
	readonly #messages: readonly ScoredMessage[];
	readonly #digests: CurrentDigests;
	readonly #blocked: BlockedAttempts;
	/** The IDs of the Sessions that this Invocation ran with the errored ones. */
	readonly #own = new Set<string>();
	#chains: readonly MessageSessions[];

	constructor({ messages, digests, chains, blocked }: CurrentConversation) {
		this.#messages = messages;
		this.#digests = digests;
		this.#chains = chains;
		this.#blocked = new BlockedAttempts({ messages, digests, records: blocked });
	}

	/**
	 * The Attempts whose replies hold. The reads of a new Session can rule out an older one and every
	 * message after it. The first Session of an Attempt can then remain without the ones that followed it.
	 */
	get candidates() {
		return reusableAttempts(this.#chains, this.#digests, this.#own);
	}

	/** The candidates by what they are worth on this machine. */
	async select<Resume>({ resumeOf, hasEnded }: AttemptReader<Resume>) {
		return await selectAttempts<StoredAttempt, Resume>(this.candidates, this.#messages.length, {
			firstUnscored: attempt => firstUnscored(attempt, this.#messages),
			recorded: attempt => {
				const { id } = lastOf(attempt);
				return this.owns(id) ? attempt : this.#blocked.recorded(attempt, this.#chains);
			},
			resumeOf,
			hasEnded,
		});
	}

	/** Why the Case reuses its stored Attempts or runs new Sessions. */
	// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- the report owns the closed set of reasons
	reuseOf(chosen: readonly OpenOrFinished[]): Reuse {
		const open = chosen.filter(({ resume }) => typeof resume !== 'undefined');
		if (open.length === 0 && chosen.length > 0) return { type: 'reused' };

		// The first message without a reusable Session explains the new ones.
		const next = this.#chains[Math.max(0, ...open.map(({ attempt }) => attempt.length))];
		if (typeof next === 'undefined') {
			throw new TypeError('An open Attempt has no next message.');
		}

		// These Attempts never sent the message although others did.
		const { length: answered } = reusableSessions(next, this.#digests);
		return answered > 0 ? { type: 'reused' } : rerunOf(next, this.#digests);
	}

	add(message: number, entry: StoredEntry) {
		this.#own.add(entry.id);
		this.#chains = this.#chains.map((chain, index) =>
			index === message ? { ...chain, sessions: [...chain.sessions, entry] } : chain,
		);
	}

	/** This Invocation ran the Session. */
	owns(session: string) {
		return this.#own.has(session);
	}

	/** Another Invocation can have stored Sessions since the last Wave. */
	reread({ chains, blocked }: StoredConversation) {
		this.#chains = chains;
		this.#blocked.reread(blocked);
	}

	/**
	 * The record that an Attempt lacks after a Grader blocked its message `index`. `reachable` holds the
	 * current digest of everything that a Session of the conversation can reach.
	 */
	recordBlocked(attempt: StoredAttempt, index: number, reachable: ReusableSession['state']) {
		const record = this.#blocked.missing(attempt, index, { chains: this.#chains, reachable });
		if (typeof record !== 'undefined') this.#blocked.add(record);
		return record;
	}
}

/**
 * The stored Attempts whose replies hold for the current inputs. `own` holds the IDs of the Sessions
 * that this Invocation ran.
 */
export function reusableAttempts(
	chains: readonly MessageSessions[],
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
