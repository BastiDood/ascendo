import type { RunRecord } from '@ascendo/reporter';

export interface ProgressEvents {
	readonly onPlanned: (count: number) => void;
	readonly onFinished: (run: RunRecord) => void;
}

/** The Runs of one Case in one Condition that a step of the Scheduler wants. */
export interface RunBudget {
	/** Those of earlier steps included. */
	readonly runs: number;
	/** Those that earlier steps finished. */
	readonly before: number;
}

/**
 * Reports each planned Run of a step as finished exactly once. Disposal reports those that a stop cut
 * off.
 */
export class RunProgress implements Disposable {
	readonly #before: number;
	readonly #events: ProgressEvents;
	readonly #interrupt: (attempt: number) => RunRecord;
	#planned: number;
	#finished = 0;

	constructor(
		{ runs, before }: RunBudget,
		events: ProgressEvents,
		interrupt: (attempt: number) => RunRecord,
	) {
		this.#before = before;
		this.#planned = Math.max(0, runs - before);
		this.#events = events;
		this.#interrupt = interrupt;
		if (this.#planned > 0) events.onPlanned(this.#planned);
	}

	/** Attempts that take the place of finished ones raise the plan. */
	require(missing: number) {
		const due = this.#finished + missing;
		if (due <= this.#planned) return;

		this.#events.onPlanned(due - this.#planned);
		this.#planned = due;
	}

	[Symbol.dispose]() {
		while (this.#finished < this.#planned) {
			this.finish(this.#interrupt(this.#before + this.#finished + 1));
		}
	}

	finish(run: RunRecord) {
		++this.#finished;
		this.#events.onFinished(run);
	}
}
