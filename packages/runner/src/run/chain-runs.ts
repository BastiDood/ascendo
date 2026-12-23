import type { FinishedRun } from '@ascendo/reporter';

import type { Start } from './chain.ts';
import {
	rerunOf,
	reusableSessions,
	type CurrentDigests,
	type Reuse,
	type StoredChain,
} from './reuse.ts';
import type { StoredEntry } from './store.ts';

/** What the store holds of a chain while the invocation holds its lock. */
export interface ReadChain {
	readonly stored: StoredChain<StoredEntry>;
	/** This machine has every score of the session or can compute it. */
	readonly usable: (session: StoredEntry) => boolean;
}

export interface OpenedChain extends ReadChain {
	readonly start: Start;
	readonly key: string;
	readonly digests: CurrentDigests;
	/** Why the chain starts empty. Present only when the invocation already knows it. */
	readonly emptied?: Reuse;
}

/** The sessions of a case in one condition that this invocation counts. */
export class ChainRuns {
	readonly start: Start;
	readonly key: string;
	readonly reuse: Reuse;
	/** The record of each counted session by its ID. A later wave counts it again. */
	readonly records: Map<string, Promise<FinishedRun>>;
	readonly #digests: CurrentDigests;
	/** The sessions that this invocation ran, errored ones included. */
	readonly #own: Map<string, StoredEntry>;
	readonly #read: ReadChain;

	/** `last` holds what earlier waves of the same chain ran. */
	constructor({ start, key, digests, emptied, stored, usable }: OpenedChain, last?: ChainRuns) {
		if (typeof last === 'undefined') {
			this.records = new Map<string, Promise<FinishedRun>>();
			this.#own = new Map<string, StoredEntry>();
		} else {
			this.records = last.records;
			this.#own = last.#own;
		}
		this.start = start;
		this.key = key;
		this.#digests = digests;
		this.#read = { stored, usable };
		this.reuse = emptied ?? this.#reuse();
	}

	#reuse(): Reuse {
		const { stored, usable } = this.#read;
		const holding = reusableSessions(stored, this.#digests);
		if (holding.some(session => usable(session))) return { type: 'reused' };
		return holding.length > 0 ? { type: 'unscored' } : rerunOf(stored, this.#digests);
	}

	/**
	 * The reads of a new session can rule out an older one. An errored session of this invocation
	 * keeps its place. Only a later invocation runs it again.
	 */
	get entries() {
		const { stored, usable } = this.#read;
		const others = stored.sessions.filter(({ id }) => !this.#own.has(id));
		const counted = reusableSessions(
			{ ...stored, sessions: [...others, ...this.#own.values()] },
			this.#digests,
			session => this.#own.has(session.id) || usable(session),
		);
		return [...counted, ...this.#own.values().filter(({ completed }) => !completed)];
	}

	/** This invocation ran the session. */
	owns({ id }: StoredEntry) {
		return this.#own.has(id);
	}

	add(entry: StoredEntry) {
		this.#own.set(entry.id, entry);
	}

	/** The same runs for the next wave. Another invocation can have stored sessions in between. */
	reread(chain: ReadChain) {
		const { start, key, reuse: emptied } = this;
		return new ChainRuns({ ...chain, start, key, emptied, digests: this.#digests }, this);
	}
}
