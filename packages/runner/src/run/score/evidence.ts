import { fsum } from 'd3-array';

import {
	newcombe,
	paired,
	pooledOf,
	type Interval,
	type PairedSample,
	type Pooled,
	type Tally,
} from './statistics.ts';

/** The tallies of one counted case: a counted run on both sides. */
export interface CountedCase {
	readonly subject: Tally;
	readonly reference: Tally;
}

/** What a Verdict and the planner read of the counted Cases. Every Case counts equally. */
export class Evidence {
	readonly subject: Pooled;
	readonly reference: Pooled;
	readonly pooled: Interval;
	readonly estimate: number;
	/** Absent for one Case. */
	readonly sample: PairedSample;

	constructor(counted: readonly CountedCase[]) {
		const differences = counted.map(
			({ subject, reference }) => rateOf(subject) - rateOf(reference),
		);
		this.subject = pooledOf(counted, ({ subject }) => subject);
		this.reference = pooledOf(counted, ({ reference }) => reference);
		this.pooled = newcombe(this.subject, this.reference);
		this.estimate = fsum(differences) / differences.length;
		this.sample = paired(this.estimate, differences);
	}
}

/** The mean score of the subject minus that of the reference; absent unless both have a counted run. */
export function differenceOf(subject: Tally, reference: Tally) {
	if (!isComparable({ subject, reference })) return;

	return rateOf(subject) - rateOf(reference);
}

type RunCount = Pick<Tally, 'runs'>;

interface ComparedRuns {
	readonly subject: RunCount;
	readonly reference: RunCount;
}

/** A Case counts when both sides have a counted Run. */
export function isComparable({ subject, reference }: ComparedRuns) {
	return subject.runs > 0 && reference.runs > 0;
}

/** The mean score of the counted runs of a tally; it needs one. */
export function rateOf({ total, runs }: Tally) {
	return total / runs;
}
