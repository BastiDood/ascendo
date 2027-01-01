import type { Interval, PinVerdict, Role, RoleVerdict, Verdict } from '@ascendo/reporter';
import { descending, fsum, mean, min } from 'd3-array';
import type { Writable } from 'type-fest';

import { byRole } from '#score/roles.ts';

import { DECISIVE, Evidence, type Direction, type Weight } from './evidence.ts';
import type { JudgedCase, Reading, ScheduledCase } from './readings.ts';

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

/**
 * Project a perfect Plugin against zero credit on every requested Baseline.
 * A skipped Baseline retains its conservative bound. A Canary loss can change
 * which Baselines run, so this projection must never stop the Scheduler.
 */
export function limitedRoles(cases: readonly ScheduledCase[], maxRuns: number) {
	const limited = new Set<Role>();
	for (const [role, members] of byRole(cases)) {
		const ideal = members.map(({ id, root, needsBaseline }) => ({
			id,
			root,
			role,
			subject: [1],
			reference: role === 'target' || needsBaseline ? [0] : [],
		}));
		if (fallsShort(role, ideal, maxRuns)) limited.add(role);
	}
	return limited;
}

/** At the limit, project the Baselines actually collected. Catch-up can change their coverage. */
export function judgeRoles(cases: Iterable<JudgedCase>, minRuns: number, maxRuns: number) {
	return byRole(cases)
		.map(([role, members]) => {
			const result = judgeAgainstBaseline(role, members, minRuns);
			if (
				result.verdict !== 'INCONCLUSIVE' ||
				result.attempts !== maxRuns ||
				result.interrupted
			) {
				return result;
			}

			const ideal = members.map(({ id, root, subject, reference }) => ({
				id,
				root,
				role,
				subject: subject.map(() => 1),
				reference: reference.map(() => 0),
			}));
			if (fallsShort(role, ideal, 1)) result.insufficientCases = true;
			return result;
		})
		.toArray();
}

/** The Verdict of one Role against the Baseline Condition with what its Attempts measured. */
export function judgeAgainstBaseline(role: Role, members: readonly JudgedCase[], minRuns: number) {
	const results = resultsOf(role, members);
	// Catch-up can make a shorter prefix look decisive before the triggering Attempt finishes.
	const interrupted = members.some(({ interrupted }) => interrupted);
	const { verdict, attempts, withinMargin } = interrupted
		? { verdict: 'INCONCLUSIVE' as const, attempts: results.length, withinMargin: false }
		: decide(role, results, minRuns);
	const judged: Writable<RoleVerdict> = {
		...hypothesisOf(role),
		role,
		cases: members.length,
		attempts,
		verdict,
	};
	if (interrupted) judged.interrupted = true;
	if (withinMargin) judged.withinMargin = true;

	const measured = measure(role, members, results);
	if (typeof measured !== 'undefined') judged.measured = measured;
	return judged satisfies RoleVerdict;
}

function fallsShort(role: Role, ideal: readonly JudgedCase[], repetitions: number) {
	const { margin } = hypothesisOf(role);
	const evidence = new Evidence(role, 'above', -margin);
	for (const { results } of resultsOf(role, ideal)) {
		for (const result of results) evidence.add(result.lowest, result);
	}
	return evidence.repeated(repetitions) < DECISIVE;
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
		// A range cannot supply a point estimate. Keep the confidence interval.
		const own = observedMean(subject, length);
		const other = observedMean(reference, length);
		if (own === null || other === null) return { interval: intervalOf(role, attempts) };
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

function observedMean(scores: readonly Reading[], length: number) {
	let count = 0;
	let total = 0;
	for (const score of scores.values().take(length)) {
		if (score === null) continue;
		if (typeof score !== 'number') return null;
		total += score;
		++count;
	}

	if (count > 0) return total / count;
}

/** Every mean change that the evidence does not rule out. The Verdict reads the same evidence. */
function intervalOf(role: Role, attempts: readonly AttemptResults[]) {
	return {
		lower: boundOf(role, attempts, 'above'),
		upper: boundOf(role, attempts, 'below'),
	} satisfies Interval;
}

/** Edit selection compares only the lower bounds. It needs neither means nor upper bounds. */
export function lowerBoundOf(role: Role, members: readonly JudgedCase[]) {
	const attempts = resultsOf(role, members);
	if (attempts.length === 0) throw new TypeError('No measurement for the candidate edit.');
	return boundOf(role, attempts, 'above');
}

/** The bound that is closest to the estimate among those that the evidence rules out. */
function boundOf(role: Role, attempts: readonly AttemptResults[], direction: Direction) {
	const edge = direction === 'above' ? 'lowest' : 'highest';
	let ruledOut = edge === 'lowest' ? -1 : 1;
	let open = -ruledOut;
	for (let left = HALVINGS; left > 0; --left) {
		const middle = (ruledOut + open) / 2;
		const evidence = new Evidence(role, direction, middle);
		for (const { results } of attempts) {
			for (const result of results) evidence.add(result[edge], result);
		}

		if (evidence.value >= DECISIVE) ruledOut = middle;
		else open = middle;
	}
	return ruledOut;
}

/**
 * Only a negative answer is final before the requested Runs finish. Give pending
 * Plugin Runs full credit and pending requested Baselines zero. Perfect optional
 * Baselines then test both non-inferiority and a possible loss within the margin.
 */
export function canSustainWithoutCatchUp(
	members: readonly JudgedCase[],
	depth: number,
	requested: ReadonlyMap<string, number>,
) {
	const perfect = Array.from({ length: depth }, () => 1);
	const projected = members.map(({ id, root, role, subject, reference }) => {
		const count = requested.get(id) ?? 0;
		return {
			id,
			root,
			role,
			subject: subject.length === 0 ? perfect : filled(subject, depth, 0),
			reference: count === 0 ? perfect : filled(reference, depth, count),
		};
	});
	const { verdict } = baselineVerdictOf('canary', projected, depth);
	return verdict === 'SUSTAINED';
}

/** Keep every observed bound. Only the missing suffix receives projected scores. */
function filled(readings: readonly Reading[], depth: number, zeroes: number) {
	if (readings.length === depth) return readings;

	const projected = readings.slice();
	while (projected.length < depth) projected.push(projected.length < zeroes ? 0 : 1);
	return projected;
}

/** Decide at the current depth. A Baseline collected after a loss must include the Attempt that exposed it. */
export function baselineVerdictOf(role: Role, members: readonly JudgedCase[], minRuns: number) {
	return decide(role, resultsOf(role, members), minRuns);
}

function decide(
	role: Role,
	attempts: readonly AttemptResults[],
	minRuns: number,
): BaselineDecision {
	const { margin } = hypothesisOf(role);
	const above = new Evidence(role, 'above', -margin);
	const below = new Evidence(role, 'below', 0);
	for (const { results } of attempts) {
		for (const result of results) {
			above.add(result.lowest, result);
			below.add(result.highest, result);
		}
	}

	const eligible = attempts.length >= minRuns;
	const last = attempts.at(-1);
	const holds = eligible && last?.isReached === true && above.value >= DECISIVE;
	const regressed = eligible && below.value >= DECISIVE;
	let verdict: Verdict = 'INCONCLUSIVE';
	if (regressed) verdict = 'REGRESSED';
	else if (holds) verdict = verdictFor(role);
	return { verdict, attempts: attempts.length, withinMargin: regressed && holds };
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
function resultsOf(role: Role, members: readonly JudgedCase[]) {
	const conversations = Map.groupBy(members, ({ root }) => root);
	const scale = scaleOf(conversations.values().map(({ length }) => length));
	const unreached = new Set(members);
	const count = min(members, member => comparableAttempts(role, member)) ?? 0;
	return Array.from({ length: count }, (_, attempt): AttemptResults => {
		for (const member of unreached) {
			const reading = member.subject[attempt];
			if (typeof reading === 'undefined' || reading === null) continue;
			if (typeof reading === 'number' || !('withheld' in reading)) unreached.delete(member);
		}
		return {
			results: Array.from(conversations.values(), own => resultOf(own, attempt, scale)),
			isReached: unreached.size === 0,
		};
	});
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

/** A skipped Canary Baseline leaves the Plugin Attempt comparable. */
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

function resultOf(members: readonly JudgedCase[], attempt: number, { leastBase, divisor }: Scale) {
	let lowest = 0;
	let highest = 0;
	for (const { subject, reference } of members) {
		const current = subject[attempt];
		const previous = reference[attempt];
		lowest += minimumChange(current, previous);
		highest -= minimumChange(previous, current);
	}

	const { length } = members;
	return {
		weight: length / divisor,
		excess: Math.max(leastBase, length) / divisor - 1,
		lowest: lowest / divisor,
		highest: highest / divisor,
	} satisfies Result;
}

/** A missing reference or an Unavailable prerequisite permits the full unit interval. */
function minimumChange(to: Reading | undefined, from: Reading | undefined) {
	const least = typeof to === 'number' ? to : (to?.score ?? 0);
	const most = typeof from === 'number' ? from : (from?.scoreUpper ?? from?.score ?? 1);
	return least - most;
}

/** What turns the size of a conversation into its weight. */
interface Scale {
	/** The least base of a conversation. A longer one has its own size as its base. */
	readonly leastBase: number;
	/** The mean base of all conversations of the Role. */
	readonly divisor: number;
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

/** Halvings of a range of 2. The bound is then closer than any report shows. */
const HALVINGS = 20;
