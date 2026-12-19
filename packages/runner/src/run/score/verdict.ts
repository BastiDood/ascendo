import type { Interval, RoleVerdict, Verdict } from '@ascendo/reporter';
import { fsum } from 'd3-array';
import type { Writable } from 'type-fest';

import type { PlannedTurn } from '#run/plan/index.ts';
import { ROLES, type Role } from '#run/role.ts';

import { Evidence, isCounted, rateOf, type CountedCase } from './evidence.ts';
import { detectable, MARGIN, unionOf, type Tally } from './statistics.ts';

export { VERDICTS, type RoleVerdict, type Verdict } from '@ascendo/reporter';

export interface Hypothesis {
	readonly test: 'superiority' | 'non-inferiority' | 'non-regression';
	/** The verdict holds when the whole interval lies above `-margin`. */
	readonly margin: number;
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

	const evidence = new Evidence(counted);
	const { estimate, pooled, shared } = evidence;

	// The paired interval assumes independent Cases. Shared branches contribute one sum per start.
	const union = unionOf(pooled, shared ?? evidence.sample?.interval);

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
