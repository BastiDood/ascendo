import { fsum } from 'd3-array';

import type { PlannedTurn } from '#run/plan/index.ts';

import {
	newcombe,
	paired,
	pooledOf,
	startInterval,
	type Interval,
	type PairedSample,
	type Pooled,
	type Tally,
} from './statistics.ts';

export interface RecordingCounts {
	readonly cases: number;
	readonly roots: number;
	readonly largest: number;
}

/** The tallies of one counted case: a completed run on both sides. */
export interface CountedCase {
	readonly root?: PlannedTurn | undefined;
	readonly subject: Tally;
	readonly reference: Tally;
}

/** Group completed pairs by first Turn. Each standalone Case contributes one start. */
export class Evidence {
	readonly recordings?: RecordingCounts;
	readonly shared?: Interval;
	readonly subject: Pooled;
	readonly reference: Pooled;
	readonly pooled: Interval;
	readonly estimate: number;

	readonly #differences: readonly number[];
	#sample: PairedSample;

	constructor(counted: readonly CountedCase[]) {
		const starts = new Map<PlannedTurn, number[]>();
		const sums: number[] = [];
		let largest = 0;

		this.#differences = counted.map(({ subject, reference, root }) => {
			const difference = rateOf(subject) - rateOf(reference);

			if (typeof root === 'undefined') {
				sums.push(difference);
			} else {
				const group = starts.getOrInsertComputed(root, () => []);
				group.push(difference);
				largest = Math.max(largest, group.length);
			}

			return difference;
		});

		if (starts.size > 0) {
			this.recordings = { cases: counted.length - sums.length, roots: starts.size, largest };
		}

		if (largest > 1) {
			for (const group of starts.values()) sums.push(fsum(group));
			this.shared = startInterval(sums, largest, counted.length);
		}

		this.subject = pooledOf(counted, ({ subject }) => subject);
		this.reference = pooledOf(counted, ({ reference }) => reference);
		this.pooled = newcombe(this.subject, this.reference);
		this.estimate = fsum(this.#differences) / this.#differences.length;
	}

	/** A shared Verdict never reads the paired spread. Planning first checks the start floor. */
	get sample() {
		this.#sample ??= paired(this.#differences, this.estimate);
		return this.#sample;
	}
}

/** The mean score of the subject minus that of the reference; absent unless both completed a run. */
export function differenceOf(subject: Tally, reference: Tally) {
	if (!isCounted({ subject, reference })) return;

	return rateOf(subject) - rateOf(reference);
}

/** A case counts when both sides completed a run. */
export function isCounted({ subject, reference }: CountedCase) {
	return subject.runs > 0 && reference.runs > 0;
}

/** The mean score of the completed runs of a tally; it needs a completed run. */
export function rateOf({ total, runs }: Tally) {
	return total / runs;
}
