import type { FinishedRun } from '@ascendo/reporter';

import {
	lastOf,
	type FinishedAttempt,
	type ResumableAttempt,
	type Selection,
	type StoredAttempt,
	type StoredAttempts,
} from '#run/attempts/index.ts';
import type { ResumeData } from '#run/resume.ts';

/** A stored Attempt that a Wave counts. It has its Resume Data when a message must follow. */
export type ChosenAttempt =
	| FinishedAttempt<StoredAttempt>
	| ResumableAttempt<StoredAttempt, ResumeData>;

/** The Attempts of one Case in one Condition that this Invocation counts with their records. */
export class ConversationRuns {
	readonly #stored: StoredAttempts;
	readonly #records = new Map<string, Promise<FinishedRun>>();
	/** The first Session of each stored Attempt that does not count on this machine. */
	#ignored: ReadonlySet<string> = new Set<string>();
	/** The first Session of each Attempt of another conversation that this machine can continue. */
	#resumable: ReadonlySet<string> = new Set<string>();

	constructor(stored: StoredAttempts) {
		this.#stored = stored;
	}

	/**
	 * The Attempts that count. Those that belong to this conversation come first. Nobody pays for the
	 * open messages of another one while there are enough. Each group is in the order of its start.
	 */
	get attempts() {
		const { true: resumable = [], false: current = [] } = Object.groupBy(
			this.#stored.candidates.filter(([{ id }]) => !this.#ignored.has(id)),
			([{ id }]) => (this.#resumable.has(id) ? 'true' : 'false'),
		);
		return [...current, ...resumable];
	}

	/** The Attempts that already belong to this conversation. */
	get held() {
		const { length } = this.attempts.filter(([{ id }]) => !this.#resumable.has(id));
		return length;
	}

	/** The latest selection holds until the next one. */
	apply({
		current,
		resumable,
	}: Pick<Selection<StoredAttempt, ResumeData>, 'current' | 'resumable'>) {
		this.#resumable = firstIds(resumable.values().map(({ attempt }) => attempt));
		this.#ignored = firstIds(this.#stored.candidates)
			.difference(firstIds(current.values().map(({ attempt }) => attempt)))
			.difference(this.#resumable);
	}

	/** The record of an Attempt. A changed Attempt has another last Session and gets a new record. */
	async record(attempt: StoredAttempt, create: () => Promise<FinishedRun>) {
		const { id } = lastOf(attempt);
		return await this.#records.getOrInsertComputed(id, create);
	}

	/** The Runs of a Wave of `count` that have no record yet. */
	missing(count: number) {
		const { length } = this.recorded(count);
		return count - length;
	}

	/** The records of the first `count` Attempts. */
	recorded(count: number) {
		return this.attempts.slice(0, count).reduce<Promise<FinishedRun>[]>((known, attempt) => {
			const { id } = lastOf(attempt);
			const record = this.#records.get(id);
			if (typeof record !== 'undefined') known.push(record);
			return known;
		}, []);
	}
}

function firstIds(attempts: Iterable<StoredAttempt>) {
	return new Set(Iterator.from(attempts).map(([{ id }]) => id));
}
