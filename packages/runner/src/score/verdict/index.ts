import type { Interval, PinVerdict, Role, RoleVerdict, Verdict } from '@ascendo/reporter';
import { descending, fsum, mean, min } from 'd3-array';
import type { Writable } from 'type-fest';

import { byRole } from '#score/roles.ts';

import { DECISIVE, Evidence, type Direction, type Weight } from './evidence.ts';
import type { JudgedCase, Reading } from './readings.ts';

/** How much lower than its reference the mean score of a Canary, or of any Role against the Pin, may be while it holds. */
const MARGIN = 0.1;

/** The confidence of every interval of the report. Each direction can be wrong in 1 of `DECISIVE` comparisons. */
export const CONFIDENCE = 1 - 2 / DECISIVE;

/** What the evidence says about a Role. */
export interface Decision {
	readonly verdict: Verdict;
	/** The Attempts that the Verdict used. */
	readonly attempts: number;
}

interface BaselineDecision extends Decision {
	/** The Role regressed. Its loss is still below the margin. */
	readonly withinMargin: boolean;
}

/** One Verdict against the Baseline Condition for each Role that has a Case. */
export function judgeRoles(cases: Iterable<JudgedCase>) {
	return byRole(cases)
		.map(([role, members]) => judgeAgainstBaseline(role, members))
		.toArray();
}

/** The Verdict of one Role against the Baseline Condition with what its Attempts measured. */
export function judgeAgainstBaseline(role: Role, members: readonly JudgedCase[]) {
	const results = resultsOf(role, members);
	const { verdict, attempts, withinMargin } = decide(role, results);
	const judged: Writable<RoleVerdict> = {
		...hypothesisOf(role),
		role,
		cases: members.length,
		attempts,
		verdict,
	};
	if (withinMargin) judged.withinMargin = true;

	const measured = measure(role, members, results.slice(0, attempts));
	if (typeof measured !== 'undefined') judged.measured = measured;
	return judged satisfies RoleVerdict;
}

/**
 * The Verdict of one Role against the pinned means. No Role may fall behind by the margin or more. A
 * Role that beats the Pin improves. The pinned mean is itself a measurement. A smaller loss can thus be
 * chance.
 */
export function judgeAgainstPin(role: Role, members: readonly JudgedCase[]) {
	const results = resultsOf(role, members);
	const { verdict, attempts } = decideAgainstPin(role, results);
	const judged: Writable<Omit<PinVerdict, 'excluded'>> = {
		test: 'non-regression',
		margin: MARGIN,
		role,
		cases: members.length,
		attempts,
		verdict,
	};
	const measured = measure(role, members, results);
	if (typeof measured !== 'undefined') judged.measured = measured;
	return judged;
}

/** The means of the Runs that the Verdict used and the interval of their change. Absent without an Attempt. */
function measure(role: Role, members: readonly JudgedCase[], attempts: readonly AttemptResults[]) {
	const { length } = attempts;
	if (length === 0) return;

	const subjects: number[] = [];
	const references: number[] = [];
	const changes: number[] = [];
	for (const { subject, reference } of members) {
		// The mean leaves out a Blocked Canary.
		const own = mean(subject.values().take(length));
		const other = mean(reference.values().take(length));
		if (typeof own !== 'undefined') subjects.push(own);
		if (typeof other !== 'undefined') references.push(other);
		if (typeof own !== 'undefined' && typeof other !== 'undefined') changes.push(own - other);
	}

	const measured: Writable<NonNullable<RoleVerdict['measured']>> = {
		interval: intervalOf(role, attempts),
	};
	if (subjects.length > 0) measured.subjectMean = fsum(subjects) / subjects.length;
	// A mean over some of the Cases would describe another Role.
	if (references.length === members.length) {
		measured.referenceMean = fsum(references) / references.length;
	}
	if (changes.length === members.length) measured.estimate = fsum(changes) / changes.length;
	return measured;
}

/** Every mean change that the evidence does not rule out. The Verdict reads the same evidence. */
function intervalOf(role: Role, attempts: readonly AttemptResults[]) {
	return {
		lower: boundOf('above', ({ lowest }) => lowest),
		upper: boundOf('below', ({ highest }) => highest),
	} satisfies Interval;

	/** The bound that is closest to the estimate among those that the evidence rules out. */
	function boundOf(direction: Direction, changeOf: (result: Result) => number) {
		let ruledOut = direction === 'above' ? -1 : 1;
		let open = -ruledOut;
		for (let left = HALVINGS; left > 0; --left) {
			const middle = (ruledOut + open) / 2;
			const evidence = new Evidence(role, direction, middle);
			for (const { results } of attempts) {
				for (const result of results) evidence.add(changeOf(result), result);
			}

			if (evidence.value >= DECISIVE) ruledOut = middle;
			else open = middle;
		}
		return ruledOut;
	}
}

/** The Verdict of the first `depth` Attempts of a Role. The Scheduler asks after each one. */
export function verdictWithin(role: Role, members: readonly JudgedCase[], depth: number) {
	return decide(role, resultsOf(role, members, depth));
}

/** The first Verdict stands. A later Attempt cannot change it. */
function decide(role: Role, attempts: readonly AttemptResults[]): BaselineDecision {
	const { margin } = hypothesisOf(role);
	const above = new Evidence(role, 'above', -margin);
	const below = new Evidence(role, 'below', 0);
	for (const [index, { results, isReached }] of attempts.entries()) {
		for (const result of results) {
			above.add(result.lowest, result);
			below.add(result.highest, result);
		}

		const holds = isReached && above.value >= DECISIVE;
		const regressed = below.value >= DECISIVE;
		if (holds || regressed) {
			return {
				verdict: regressed ? 'REGRESSED' : verdictFor(role),
				attempts: index + 1,
				withinMargin: regressed && holds,
			};
		}
	}
	return { verdict: 'INCONCLUSIVE', attempts: attempts.length, withinMargin: false };
}

/** A Target must beat the Baseline. A Canary must not fall behind it by the margin or more. */
function hypothesisOf(role: Role) {
	switch (role) {
		case 'target':
			return { test: 'superiority', margin: 0 } as const;
		case 'canary':
			return { test: 'non-inferiority', margin: MARGIN } as const;
	}
}

function verdictFor(role: Role) {
	switch (role) {
		case 'target':
			return 'IMPROVED';
		case 'canary':
			return 'SUSTAINED';
	}
}

/** The Verdict against the pinned means without its measurements. */
export function pinVerdictOf(role: Role, members: readonly JudgedCase[]) {
	return decideAgainstPin(role, resultsOf(role, members));
}

/** Nothing stops for this comparison. It reads every Attempt once. */
function decideAgainstPin(role: Role, attempts: readonly AttemptResults[]): Decision {
	const gained = new Evidence(role, 'above', 0);
	const held = new Evidence(role, 'above', -MARGIN);
	const lost = new Evidence(role, 'below', -MARGIN);
	for (const { results } of attempts) {
		for (const result of results) {
			gained.add(result.lowest, result);
			held.add(result.lowest, result);
			lost.add(result.highest, result);
		}
	}

	const last = attempts.at(-1);
	let verdict: Verdict = 'INCONCLUSIVE';
	if (lost.value >= DECISIVE) verdict = 'REGRESSED';
	else if (gained.value >= DECISIVE) verdict = 'IMPROVED';
	else if (held.value >= DECISIVE && last?.isReached === true) verdict = 'SUSTAINED';
	return { verdict, attempts: attempts.length };
}

/** Only an Attempt that has a result for every Case counts. The Verdict would otherwise describe other Cases from one Attempt to the next. */
function resultsOf(role: Role, members: readonly JudgedCase[], depth = Number.POSITIVE_INFINITY) {
	const conversations = Map.groupBy(members, ({ root }) => root);
	const scale = scaleOf(conversations.values().map(({ length }) => length));
	const unreached = new Set(members);
	const count = min(members, member => comparableAttempts(role, member)) ?? 0;
	return Array.from({ length: Math.min(count, depth) }, (_, attempt): AttemptResults => {
		for (const member of unreached) {
			if (member.subject[attempt] !== null) unreached.delete(member);
		}
		return {
			results: Array.from(conversations.values(), own => resultOf(own, attempt, scale)),
			isReached: unreached.size === 0,
		};
	});
}

/** A Canary needs no Baseline until one of its Runs loses credit. */
function comparableAttempts(
	role: Role,
	{ subject, reference }: Pick<JudgedCase, 'subject' | 'reference'>,
) {
	switch (role) {
		case 'target':
			return Math.min(subject.length, reference.length);
		case 'canary':
			return subject.length;
	}
}

/** What turns the size of a conversation into its weight. */
interface Scale {
	/** The least base of a conversation. A longer one has its own size as its base. */
	readonly leastBase: number;
	/** The mean base of all conversations of the Role. */
	readonly divisor: number;
}

/**
 * Every Case counts the same. A conversation with several Cases thus weighs more. Its loss must never
 * make its factor negative. If its size set the base of all others, a single long one would leave
 * little evidence. The least base is therefore the mean of the two largest sizes.
 */
function scaleOf(sizes: Iterable<number>) {
	const sorted = Array.from(sizes).sort(descending);
	const leastBase = mean(sorted.values().take(2)) ?? 1;
	return {
		leastBase,
		divisor: mean(sorted, size => Math.max(leastBase, size)) ?? leastBase,
	} satisfies Scale;
}

function resultOf(members: readonly JudgedCase[], attempt: number, { leastBase, divisor }: Scale) {
	let lowest = 0;
	let highest = 0;
	for (const { subject, reference } of members) {
		const { lowest: least, highest: most } = rangeOf(subject[attempt]);
		const { lowest: from, highest: to } = rangeOf(reference[attempt]);
		lowest += least - to;
		highest += most - from;
	}

	const { length } = members;
	return {
		weight: length / divisor,
		excess: Math.max(leastBase, length) / divisor - 1,
		lowest: lowest / divisor,
		highest: highest / divisor,
	} satisfies Result;
}

/**
 * The scores that a Run allows. A Blocked Canary and a missing Baseline tell nothing. Each bound then
 * takes the score that is worst for the Verdict that it decides.
 */
function rangeOf(reading: Reading | undefined) {
	return typeof reading === 'number' ? { lowest: reading, highest: reading } : UNKNOWN;
}

/** The Runs of one Conversation in one Attempt. They share replies and thus count as one result. */
interface Result extends Weight {
	/** The smallest and the largest change that its Runs allow times the weight. */
	readonly lowest: number;
	readonly highest: number;
}

/** What one Attempt tells of a Role. */
interface AttemptResults {
	readonly results: readonly Result[];
	/** Every Case got its message in this Attempt or in an earlier one. */
	readonly isReached: boolean;
}

const UNKNOWN = { lowest: 0, highest: 1 };

/** Halvings of a range of 2. The bound is then closer than any report shows. */
const HALVINGS = 20;
