import type { Writable } from 'type-fest';

import { ROLES, type Role } from '#run/role.ts';

import {
	detectable,
	meanOf,
	newcombe,
	paired,
	sumOf,
	type Interval,
	type Pooled,
} from './statistics.ts';

export type Verdict = 'IMPROVED' | 'SUSTAINED' | 'REGRESSED' | 'INCONCLUSIVE';

/** How much lower than the baseline the mean score of a canary may be while it holds. */
const MARGIN = 0.1;

export interface Hypothesis {
	readonly test: 'superiority' | 'non-inferiority';
	/** The verdict holds when the whole interval lies above `-margin`. */
	readonly margin: number;
}

export interface RoleVerdict extends Hypothesis {
	readonly role: Role;
	/** The cases with a completed run in both arms, which the verdict counts. */
	readonly cases: number;
	/** The cases of the role without a completed run in both arms. */
	readonly excluded: readonly string[];
	/** The mean difference over the counted cases; absent without one. */
	readonly estimate?: number;
	/** The 95% interval of the difference; absent without a counted case. */
	readonly interval?: Interval;
	readonly verdict: Verdict;
	/** The smallest distance from the null bound `-margin` that a test of this width detects with 80% power; only for `INCONCLUSIVE` with an interval. */
	readonly detectable?: number;
}

/** The completed runs of one arm of one case. */
export interface Tally {
	readonly runs: number;
	/** The sum of the scores, as fractional passes. */
	readonly total: number;
}

interface JudgedArm {
	readonly summary: Tally;
}

/** What a verdict reads of a case that ran in both arms. */
export interface JudgedCase {
	readonly id: string;
	readonly role: Role;
	readonly plugin: JudgedArm;
	readonly baseline: JudgedArm;
}

/** One verdict for each role that has a case, from the targets to the canaries. */
export function judgeRoles(cases: readonly JudgedCase[]) {
	return ROLES.flatMap(role => {
		const members = cases.filter(({ role: caseRole }) => caseRole === role);
		return members.length === 0 ? [] : [judgeRole(role, members)];
	});
}

function judgeRole(role: Role, members: readonly JudgedCase[]) {
	const hypothesis = hypothesisOf(role);
	const judged = members.map(
		({ id, plugin: { summary: plugin }, baseline: { summary: baseline } }) => ({
			id,
			plugin,
			baseline,
			difference: differenceOf(plugin, baseline),
		}),
	);
	const counted = judged.flatMap(({ difference, plugin, baseline }) =>
		typeof difference === 'undefined' ? [] : [{ difference, plugin, baseline }],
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
		pooledOf(counted.map(({ plugin }) => plugin)),
		pooledOf(counted.map(({ baseline }) => baseline)),
	);
	// A difference of scores lies in [-1, 1], so the reported interval does too.
	const interval = {
		lower: Math.max(-1, union.lower),
		upper: Math.min(1, union.upper),
	} satisfies Interval;
	const verdict = verdictOf(hypothesis, interval);
	const estimate = meanOf(differences);
	const result: Writable<RoleVerdict> = {
		role,
		...hypothesis,
		cases: differences.length,
		excluded,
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

/** The mean score of the plugin arm minus that of the baseline arm; absent unless both arms completed a run. */
export function differenceOf(plugin: Tally, baseline: Tally) {
	if (plugin.runs === 0 || baseline.runs === 0) return;

	return plugin.total / plugin.runs - baseline.total / baseline.runs;
}

/**
 * The union of the paired t-interval over the cases and the Newcombe interval over the pooled runs,
 * so that a verdict holds under the spread between the cases and under the sampling of the runs. The
 * paired interval collapses when every difference is equal, and one case has none.
 */
function unionOf(differences: readonly number[], plugin: Pooled, baseline: Pooled) {
	const pooled = newcombe(plugin, baseline);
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
		successes: sumOf(summaries.map(({ total }) => total)),
		runs: sumOf(summaries.map(({ runs }) => runs)),
	} satisfies Pooled;
}

/** The interval of the plugin minus the baseline decides; an interval across `-margin` decides nothing. */
export function verdictOf({ test, margin }: Hypothesis, { lower, upper }: Interval) {
	if (upper < -margin) return 'REGRESSED';
	if (lower <= -margin) return 'INCONCLUSIVE';

	switch (test) {
		case 'superiority':
			return 'IMPROVED';
		case 'non-inferiority':
			return 'SUSTAINED';
	}
}
