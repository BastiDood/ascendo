import { fsum } from 'd3-array';
import type { Writable } from 'type-fest';

import { ROLES, type Role } from '#run/role.ts';

import { detectable, newcombe, paired, type Interval, type Pooled } from './statistics.ts';

export const VERDICTS = ['IMPROVED', 'SUSTAINED', 'REGRESSED', 'INCONCLUSIVE'] as const;

export type Verdict = (typeof VERDICTS)[number];

/** How much lower than its reference the mean score of a canary, or of any role against the pin, may be while it holds. */
const MARGIN = 0.1;

export interface Hypothesis {
	readonly test: 'superiority' | 'non-inferiority' | 'non-regression';
	/** The verdict holds when the whole interval lies above `-margin`. */
	readonly margin: number;
}

export interface RoleVerdict extends Hypothesis {
	readonly role: Role;
	/** The cases with a completed run on both sides, which the verdict counts. */
	readonly cases: number;
	/** The cases of the role without a completed run on both sides. */
	readonly excluded: readonly string[];
	/** The mean score of the subject over the counted cases; absent without one. */
	readonly subjectMean?: number;
	/** The mean score of the reference over the counted cases; absent without one. */
	readonly referenceMean?: number;
	/** The mean difference over the counted cases, `subjectMean - referenceMean`; absent without one. */
	readonly estimate?: number;
	/** The 95% interval of the difference; absent without a counted case. */
	readonly interval?: Interval;
	readonly verdict: Verdict;
	/** The smallest distance from the null bound `-margin` that a test of this width detects with 80% power; only for `INCONCLUSIVE` with an interval. */
	readonly detectable?: number;
}

/** The completed runs of one condition of one case. */
export interface Tally {
	readonly runs: number;
	/** The sum of the scores, as fractional passes. */
	readonly total: number;
}

/** What a verdict reads of a case: the condition under test, and the condition or the pin that it is compared with. */
export interface JudgedCase {
	readonly id: string;
	readonly role: Role;
	readonly subject: Tally;
	readonly reference: Tally;
}

/**
 * One verdict for each role that has a case, from the targets to the canaries, each under the
 * hypothesis that `hypothesisFor` gives its role.
 */
export function judgeRoles(
	cases: readonly JudgedCase[],
	hypothesisFor: (role: Role) => Hypothesis,
) {
	return ROLES.flatMap(role => {
		const members = cases.filter(({ role: caseRole }) => caseRole === role);
		return members.length === 0 ? [] : [judgeRole(role, hypothesisFor(role), members)];
	});
}

function judgeRole(role: Role, hypothesis: Hypothesis, members: readonly JudgedCase[]) {
	const judged = members.map(({ id, subject, reference }) => ({
		id,
		subject,
		reference,
		difference: differenceOf(subject, reference),
	}));
	const counted = judged.flatMap(({ difference, subject, reference }) =>
		typeof difference === 'undefined' ? [] : [{ difference, subject, reference }],
	);
	const excluded = judged.flatMap(({ id, difference }) =>
		typeof difference === 'undefined' ? [id] : [],
	);
	if (counted.length === 0) {
		return {
			role,
			...hypothesis,
			cases: 0,
			excluded,
			verdict: 'INCONCLUSIVE',
		} satisfies RoleVerdict;
	}

	const differences = counted.map(({ difference }) => difference);
	const union = unionOf(
		differences,
		pooledOf(counted.map(({ subject }) => subject)),
		pooledOf(counted.map(({ reference }) => reference)),
	);
	// A difference of scores lies in [-1, 1], so the reported interval does too.
	const interval = {
		lower: Math.max(-1, union.lower),
		upper: Math.min(1, union.upper),
	} satisfies Interval;
	const verdict = verdictOf(hypothesis, interval);
	const estimate = fsum(differences) / differences.length;
	const result: Writable<RoleVerdict> = {
		role,
		...hypothesis,
		cases: differences.length,
		excluded,
		subjectMean: fsum(counted, ({ subject }) => subject.total / subject.runs) / counted.length,
		referenceMean:
			fsum(counted, ({ reference }) => reference.total / reference.runs) / counted.length,
		estimate,
		interval,
		verdict,
	};
	if (verdict === 'INCONCLUSIVE') result.detectable = detectable(union, estimate);
	return result;
}

/** A target must beat the baseline; a canary must not fall behind it by the margin or more. */
export function hypothesisOf(role: Role) {
	switch (role) {
		case 'target':
			return { test: 'superiority', margin: 0 } satisfies Hypothesis;
		case 'canary':
			return { test: 'non-inferiority', margin: MARGIN } satisfies Hypothesis;
	}
}

/**
 * Against the pin, no role may fall behind by the margin or more, and a role that beats the pin
 * improves. Both checks read the same interval, so the second needs no correction for multiplicity.
 */
export const NON_REGRESSION = { test: 'non-regression', margin: MARGIN } satisfies Hypothesis;

/** The mean score of the subject minus that of the reference; absent unless both completed a run. */
export function differenceOf(subject: Tally, reference: Tally) {
	if (subject.runs === 0 || reference.runs === 0) return;

	return subject.total / subject.runs - reference.total / reference.runs;
}

/**
 * The union of the paired t-interval over the cases and the Newcombe interval over the pooled runs,
 * so that a verdict holds under the spread between the cases and under the sampling of the runs. The
 * paired interval collapses when every difference is equal, and one case has none.
 */
function unionOf(differences: readonly number[], subject: Pooled, reference: Pooled) {
	const pooled = newcombe(subject, reference);
	const spread = paired(differences);
	return typeof spread === 'undefined'
		? pooled
		: ({
				lower: Math.min(pooled.lower, spread.lower),
				upper: Math.max(pooled.upper, spread.upper),
			} satisfies Interval);
}

/** The scores of the completed runs of several cases, as fractional passes. */
function pooledOf(summaries: readonly Tally[]) {
	return {
		successes: fsum(summaries, ({ total }) => total),
		runs: fsum(summaries, ({ runs }) => runs),
	} satisfies Pooled;
}

/** The interval of the subject minus the reference decides; an interval across `-margin` decides nothing. */
export function verdictOf({ test, margin }: Hypothesis, { lower, upper }: Interval) {
	if (upper < -margin) return 'REGRESSED';
	if (lower <= -margin) return 'INCONCLUSIVE';

	switch (test) {
		case 'superiority':
			return 'IMPROVED';
		case 'non-inferiority':
			return 'SUSTAINED';
		case 'non-regression':
			return lower > 0 ? 'IMPROVED' : 'SUSTAINED';
	}
}
