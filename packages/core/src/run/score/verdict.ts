import { fsum } from 'd3-array';
import type { Writable } from 'type-fest';

import type { PlannedTurn } from '#run/plan/index.ts';
import { ROLES, type Role } from '#run/role.ts';

import {
	detectable,
	newcombe,
	paired,
	pooledOf,
	startInterval,
	unionOf,
	type Interval,
	type Tally,
} from './statistics.ts';

export const VERDICTS = ['IMPROVED', 'SUSTAINED', 'REGRESSED', 'INCONCLUSIVE'] as const;

export type Verdict = (typeof VERDICTS)[number];

/** How much lower than its reference the mean score of a canary, or of any role against the pin, may be while it holds. */
export const MARGIN = 0.1;

export interface Hypothesis {
	readonly test: 'superiority' | 'non-inferiority' | 'non-regression';
	/** The verdict holds when the whole interval lies above `-margin`. */
	readonly margin: number;
}

export interface RoleVerdict extends Hypothesis {
	readonly role: Role;
	/** The cases with a completed run on both sides, which the verdict counts. */
	readonly cases: number;
	/** Counted Cases that continue a Turn and their distinct first Recordings per Condition. */
	readonly recordings?: {
		readonly cases: number;
		readonly roots: number;
		readonly largest: number;
	};
	/** The cases of the role without a completed run on both sides. */
	readonly excluded: readonly string[];
	/** The mean score of the subject over the counted cases; absent without one. */
	readonly subjectMean?: number;
	/** The mean score of the reference over the counted cases; absent without one. */
	readonly referenceMean?: number;
	/** The mean difference over the counted cases, `subjectMean - referenceMean`; absent without one. */
	readonly estimate?: number;
	/** The interval of the difference at the `confidence` of the report; absent without a counted case. */
	readonly interval?: Interval;
	readonly verdict: Verdict;
	/** The smallest distance from the null bound `-margin` that a test of this width detects with 80% power; absent without an interval. */
	readonly detectable?: number;
}

/** What a verdict reads of a case: the condition under test and the condition or the pin that it is compared with. */
export interface JudgedCase {
	readonly id: string;
	readonly role: Role;
	readonly subject: Tally;
	readonly reference: Tally;
}

/**
 * One verdict for each role that has a case from the targets to the canaries. Each verdict is under
 * the hypothesis that `hypothesisFor` gives its role.
 */
export function judgeRoles(
	cases: readonly JudgedCase[],
	hypothesisFor: (role: Role) => Hypothesis,
	roots?: ReadonlyMap<string, PlannedTurn>,
) {
	return ROLES.reduce<RoleVerdict[]>((verdicts, role) => {
		const members = cases.filter(({ role: caseRole }) => caseRole === role);
		if (members.length > 0) {
			const { verdict } = judgeRole(role, hypothesisFor(role), members, roots);
			verdicts.push(verdict);
		}
		return verdicts;
	}, []);
}

/** The planner and the Verdict share the same evidence in each simulated Role. */
export function judgeRole(
	role: Role,
	hypothesis: Hypothesis,
	members: readonly JudgedCase[],
	roots?: ReadonlyMap<string, PlannedTurn>,
) {
	const counted: CountedCase[] = [];
	const excluded: string[] = [];
	for (const member of members) {
		if (!isCounted(member)) {
			excluded.push(member.id);
			continue;
		}
		counted.push({
			subject: member.subject,
			reference: member.reference,
			root: roots?.get(member.id),
		});
	}
	if (counted.length === 0) {
		const verdict: RoleVerdict = {
			role,
			...hypothesis,
			cases: 0,
			excluded,
			verdict: 'INCONCLUSIVE',
		};
		return { verdict };
	}

	const evidence = unionInterval(counted);
	const { estimate, union } = evidence;
	// A difference of scores lies in [-1, 1]. The reported interval thus does too.
	const interval = {
		lower: Math.max(-1, union.lower),
		upper: Math.min(1, union.upper),
	} satisfies Interval;
	const verdict: Writable<RoleVerdict> = {
		role,
		...hypothesis,
		cases: counted.length,
		excluded,
		subjectMean: fsum(counted, ({ subject }) => rateOf(subject)) / counted.length,
		referenceMean: fsum(counted, ({ reference }) => rateOf(reference)) / counted.length,
		estimate,
		interval,
		verdict: verdictOf(hypothesis, interval),
		detectable: detectable(union, estimate),
	};
	if (typeof evidence.recordings !== 'undefined') verdict.recordings = evidence.recordings;
	return { verdict, evidence };
}

export type Evidence = ReturnType<typeof unionInterval>;

/** The planner reuses the observed spread and critical value across predictions. */
export function unionInterval(counted: readonly CountedCase[]) {
	const starts = new Map<PlannedTurn, number[]>();
	const sums: number[] = [];
	let largest = 0;

	const differences = counted.map(({ subject, reference, root }) => {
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

	let recordings: RoleVerdict['recordings'];
	if (starts.size > 0) {
		recordings = { cases: counted.length - sums.length, roots: starts.size, largest };
	}

	let shared: Interval | undefined;
	if (largest > 1) {
		for (const group of starts.values()) sums.push(fsum(group));
		shared = startInterval(sums, largest, counted.length);
	}

	const subject = pooledOf(counted, ({ subject }) => subject);
	const reference = pooledOf(counted, ({ reference }) => reference);
	const estimate = fsum(differences) / differences.length;
	const sample = paired(differences, estimate);
	const pooled = newcombe(subject, reference);

	return {
		sample,
		recordings,
		shared,
		estimate,
		subject,
		reference,
		union: unionOf(pooled, sample?.interval, shared),
	};
}

/** The interval of the subject minus the reference decides; an interval across `-margin` decides nothing. */
export function verdictOf({ test, margin }: Hypothesis, { lower, upper }: Interval): Verdict {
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

/** The tallies of one counted case: a completed run on both sides. */
export interface CountedCase {
	readonly root?: PlannedTurn | undefined;
	readonly subject: Tally;
	readonly reference: Tally;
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
 * Against the pin, no role may fall behind by the margin or more. A role that beats the pin
 * improves. Both checks read the same interval. The second thus needs no correction for
 * multiplicity.
 */
export const NON_REGRESSION = { test: 'non-regression', margin: MARGIN } satisfies Hypothesis;

/** The mean score of the subject minus that of the reference; absent unless both completed a run. */
export function differenceOf(subject: Tally, reference: Tally) {
	if (!isCounted({ subject, reference })) return;

	return rateOf(subject) - rateOf(reference);
}

/** A case counts when both sides completed a run. */
function isCounted({ subject, reference }: CountedCase) {
	return subject.runs > 0 && reference.runs > 0;
}

/** The mean score of the completed runs of a tally; it needs a completed run. */
function rateOf({ total, runs }: Tally) {
	return total / runs;
}
