import type { RunRecord } from '@ascendo/reporter';

export interface WaveBudget {
	/** The runs of each case in each condition, those of earlier waves included. */
	readonly runs: number;
	/** Those that earlier waves finished. */
	readonly before: number;
}

export interface ProgressEvents {
	readonly onPlanned: (count: number) => void;
	readonly onFinished: (run: RunRecord) => void;
}

/**
 * Reports each planned Run of a Wave as finished exactly once. The caller announced the Runs that the
 * budget adds. Disposal reports those that a stop cut off.
 */
export class WaveProgress {
	readonly #before: number;
	readonly #events: ProgressEvents;
	readonly #interrupt: (attempt: number) => RunRecord;
	#planned: number;
	#finished = 0;

	constructor(
		{ runs, before }: WaveBudget,
		events: ProgressEvents,
		interrupt: (attempt: number) => RunRecord,
	) {
		this.#before = before;
		this.#planned = runs - before;
		this.#events = events;
		this.#interrupt = interrupt;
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
