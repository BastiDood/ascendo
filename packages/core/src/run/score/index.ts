import hypergeometric from '@stdlib/stats-base-dists-hypergeometric-pmf';
import { fsum, mean, min } from 'd3-array';
import type { Writable } from 'type-fest';

import type { Grader, Trigger } from '#contract/grade.ts';
import type { Condition } from '#run/condition.ts';
import type { Verdict as JudgeVerdict } from '#run/grade/judge.ts';
import { compareTriggers, triggerKey } from '#run/invoked.ts';
import { ROLES, type Role } from '#run/role.ts';

import { wilson, type Interval } from './statistics.ts';
import { differenceOf } from './verdict.ts';

export {
	CONFIDENCE,
	POWER,
	detectable,
	pairedHalfWidth,
	unionOf,
	wilson,
	type Interval,
	type Tally,
} from './statistics.ts';
export {
	plannedRuns,
	countedCases,
	waveStopOf,
	sizedCasesOf,
	tallyOf,
	TARGET,
	type SizedCase,
	type SizedRun,
	type SizingReason,
	type WaveStop,
} from './sizing.ts';
export {
	hypothesisOf,
	judgeRoles,
	judgeRole,
	verdictOf,
	NON_REGRESSION,
	type JudgedCase,
	type RoleVerdict,
	type Verdict,
	VERDICTS,
} from './verdict.ts';

interface Graded extends Pick<Grader, 'zeroOnFailure' | 'propagateOnFailure'> {
	/** The file name of the grader. */
	readonly id: string;
	readonly weight: number;
	readonly score: number;
	/** The score or the votes came from the store. */
	readonly reused: boolean;
}

/** The outcome of a `.ts` grader, which may explain its score in a rationale. */
export interface CheckGrade extends Graded {
	readonly rationale?: string;
	readonly votes?: never;
}

/** The outcome of a judge: each vote with its reason in order. */
export interface JudgeGrade extends Graded {
	readonly votes: readonly JudgeVerdict[];
	readonly rationale?: never;
}

/** A grader explains its score either in a rationale or in the votes of a judge, never both. */
export type GraderOutcome = CheckGrade | JudgeGrade;

/** A run or a grader passes only with a perfect score. */
const THRESHOLD = 1;

/** A target whose baseline mean score reaches this leaves the plugin no room to show a gain. */
const CEILING = 0.9;

export function scoreRun(outcomes: readonly GraderOutcome[]) {
	const zeroed = outcomes.some(
		({ zeroOnFailure, score }) => zeroOnFailure === true && score < THRESHOLD,
	);
	const score = zeroed ? 0 : weightedMean(outcomes);
	return { score, passed: score >= THRESHOLD };
}

function weightedMean(outcomes: readonly GraderOutcome[]) {
	const weight = fsum(outcomes, ({ weight }) => weight);
	// Without weight, nothing showed that the run succeeded.
	return weight === 0 ? 0 : fsum(outcomes, ({ weight, score }) => weight * score) / weight;
}

export interface Summary {
	readonly runs: number;
	readonly passes: number;
	/** The sum of the scores, as fractional passes. */
	readonly total: number;
	/** Absent without a completed run, which no score could stand for. */
	readonly mean?: number;
	readonly passAtK: readonly number[];
	readonly passHatK: readonly number[];
}

export interface SuiteSummary {
	/** The cases with at least one completed run, which the aggregates count. */
	readonly cases: number;
	/** The cases without a completed run, which would otherwise count as a 0 that no run produced. */
	readonly excluded: readonly string[];
	/** Absent when no case has a completed run. */
	readonly mean?: number;
	readonly passAtK: readonly number[];
	readonly passHatK: readonly number[];
}

/**
 * The suite aggregates of the plugin condition of one role. Targets must gain and canaries must
 * hold. The aggregates of the two thus never mix.
 */
export interface RoleSummary {
	readonly role: Role;
	readonly plugin: SuiteSummary;
}

export interface ComparedRoleSummary extends RoleSummary {
	readonly baseline: SuiteSummary;
}

export interface ConditionSummary extends Summary {
	readonly finished: number;
	/** The Wilson interval of the pass rate; absent without a completed run. */
	readonly interval?: Interval;
}

/** A Grader enters the summary only after a completed Run supplies its first score. */
export interface MeasuredSummary extends Summary {
	readonly mean: number;
}

export interface GraderSummary {
	readonly id: string;
	readonly summary: MeasuredSummary;
}

export interface ConditionResult {
	readonly summary: ConditionSummary;
	readonly graders: readonly GraderSummary[];
}

export interface TriggerCount extends Trigger {
	readonly fired: number;
	/** Each mean is absent when its group of completed Plugin Runs is empty. */
	readonly firedMean?: number;
	readonly skippedMean?: number;
}

/** The counts of the completed runs of the plugin condition, out of `plugin.summary.runs`. */
export interface TriggerReading {
	readonly expected: readonly TriggerCount[];
	readonly unexpected: readonly TriggerCount[];
}

/**
 * `SATURATED`: a target whose baseline mean score is at least 0.9. `MISSED`: an expected trigger
 * did not fire in every completed run of the plugin condition.
 */
export type Flag = 'SATURATED' | 'MISSED';

export interface CaseSummary {
	readonly id: string;
	readonly role: Role;
	readonly plugin: ConditionResult;
	readonly triggers: TriggerReading;
	readonly flags: readonly Flag[];
}

export interface ComparedCaseSummary extends CaseSummary {
	readonly baseline: ConditionResult;
	/** The mean score of the plugin condition minus that of the baseline condition; absent unless both conditions completed a run. */
	readonly difference?: number;
}

export interface ScoredRun {
	readonly case: string;
	readonly condition: Condition;
	/** Only a completed run counts toward the summaries. */
	readonly status: 'completed' | 'errored';
	readonly score: number;
	readonly graders: readonly GraderOutcome[];
	/** The skills and agents of the plugin that fired; empty in the baseline condition. */
	readonly triggers: readonly Trigger[];
}

export interface CaseInput {
	readonly id: string;
	readonly role: Role;
	/** The skills and agents of the plugin that every plugin run should fire. */
	readonly triggers: readonly Trigger[];
}

/** Summarizes the plugin condition of each case and its triggers. */
export function summarizeCases(cases: readonly CaseInput[], runs: Iterable<ScoredRun>) {
	const byCase = runsByCase(runs, 'plugin');
	return cases.map(({ id, role, triggers }) => {
		const pluginRuns = byCase.get(id) ?? [];
		const plugin = summarizeRuns(pluginRuns);
		const reading = readTriggers(pluginRuns, triggers, plugin.summary);
		return {
			id,
			role,
			plugin,
			triggers: reading,
			flags: missed(reading.expected, plugin.summary.runs) ? ['MISSED'] : [],
		} satisfies CaseSummary;
	});
}

/** A completed Run lists each Trigger once. Accumulate only the scores where it fired. */
function readTriggers(
	runs: readonly ScoredRun[],
	expected: readonly Trigger[],
	{ runs: completed, total }: Summary,
) {
	const seen = new Map<string, { trigger: Trigger; scores: number[] }>();
	for (const { status, triggers, score } of runs) {
		if (!isCompleted(status)) continue;
		for (const trigger of triggers) {
			seen.getOrInsertComputed(triggerKey(trigger), () => ({
				trigger,
				scores: [],
			})).scores.push(score);
		}
	}

	const listed = new Set<string>();
	const wanted = expected.map(trigger => {
		const key = triggerKey(trigger);
		listed.add(key);
		const entry = seen.get(key);
		return triggerCount(trigger, entry?.scores ?? [], completed, total);
	});

	return {
		expected: wanted,
		unexpected: seen
			.entries()
			.filter(([key]) => !listed.has(key))
			.map(([, { trigger, scores }]) => triggerCount(trigger, scores, completed, total))
			.toArray()
			.sort(compareTriggers),
	} satisfies TriggerReading;
}

function triggerCount(
	{ plugin, kind, name }: Trigger,
	scores: readonly number[],
	completed: number,
	total: number,
) {
	const fired = scores.length;
	const sum = fsum(scores);
	const result: Writable<TriggerCount> = { plugin, kind, name, fired };
	if (fired > 0) result.firedMean = sum / fired;
	if (fired < completed) result.skippedMean = (total - sum) / (completed - fired);
	return result;
}

function missed(expected: TriggerReading['expected'], completed: number) {
	return expected.some(({ fired }) => fired < completed);
}

/** Adds the baseline condition to each case. It also adds the difference of the means and the `SATURATED` flag. */
export function compareCases(cases: readonly CaseSummary[], runs: Iterable<ScoredRun>) {
	const byCase = runsByCase(runs, 'baseline');
	return cases.map(({ id, role, plugin, triggers, flags }) => {
		const baseline = summarizeRuns(byCase.get(id) ?? []);
		const compared: Writable<ComparedCaseSummary> = {
			id,
			role,
			baseline,
			plugin,
			triggers,
			flags: saturatedOf(role, baseline.summary.mean) ? ['SATURATED', ...flags] : flags,
		};
		const difference = differenceOf(plugin.summary, baseline.summary);
		if (typeof difference !== 'undefined') compared.difference = difference;
		return compared;
	});
}

/** Summarizes the completed runs of one condition of one case; `finished` counts the errored runs too. */
function summarizeRuns(finished: readonly ScoredRun[]) {
	const scores: number[] = [];
	const graderScores = new Map<string, [number, ...number[]]>();
	for (const { status, score, graders } of finished) {
		if (!isCompleted(status)) continue;

		scores.push(score);
		for (const { id, score: own } of graders) {
			const previous = graderScores.get(id);
			if (typeof previous === 'undefined') graderScores.set(id, [own]);
			else previous.push(own);
		}
	}

	const summary: Writable<ConditionSummary> = {
		...summarize(scores),
		finished: finished.length,
	};
	if (summary.runs > 0) {
		summary.interval = wilson({ successes: summary.passes, runs: summary.runs });
	}
	return {
		summary,
		graders: graderScores
			.entries()
			.map(([id, own]) => ({ id, summary: summarize(own) }))
			.toArray(),
	} satisfies ConditionResult;
}

/** Only a completed run counts; an errored session may have stopped before its triggers and graders. */
function isCompleted(status: ScoredRun['status']) {
	return status === 'completed';
}

export function summarize(scores: readonly [number, ...number[]]): MeasuredSummary;
export function summarize(scores: readonly number[]): Summary;
export function summarize(scores: readonly number[]) {
	const runs = scores.length;
	const { length: passes } = scores.filter(score => score >= THRESHOLD);
	const total = fsum(scores);

	const passAtK: number[] = [];
	const passHatK: number[] = [];
	const summary: Writable<Summary> = { runs, passes, total, passAtK, passHatK };
	if (runs === 0) return summary;

	summary.mean = total / runs;
	const rate = passes / runs;
	passAtK.push(rate);
	passHatK.push(rate);
	// Draw k Runs without replacement. At least one passes unless all k fail.
	for (let k = 2; k <= runs; ++k) {
		passAtK.push(1 - hypergeometric(k, runs, runs - passes, k));
		passHatK.push(hypergeometric(k, runs, passes, k));
	}
	return summary;
}

/** The runs of `condition` by case, so that no case reads the runs of the others. */
function runsByCase(runs: Iterable<ScoredRun>, condition: Condition) {
	const byCase = new Map<string, ScoredRun[]>();
	for (const run of runs) {
		if (run.condition === condition) byCase.getOrInsertComputed(run.case, () => []).push(run);
	}
	return byCase;
}

/** Only a target needs room to gain; a canary is meant to pass without the plugin. */
function saturatedOf(role: Role, baseline: number | undefined) {
	switch (role) {
		case 'target':
			return typeof baseline !== 'undefined' && baseline >= CEILING;
		case 'canary':
			return false;
	}
}

export interface SuiteCondition {
	readonly id: string;
	readonly summary: Summary;
}

/** Both conditions of each role that has a case from the targets to the canaries. */
export function compareRoles(cases: readonly ComparedCaseSummary[]) {
	return membersOf(cases).map(
		({ role, members }) =>
			({
				role,
				baseline: summarizeSuite(
					members.map(({ id, baseline }) => ({ id, summary: baseline.summary })),
				),
				plugin: summarizeSuite(
					members.map(({ id, plugin }) => ({ id, summary: plugin.summary })),
				),
			}) satisfies ComparedRoleSummary,
	);
}

/** The cases of one role. */
interface RoleMembers<T extends CaseSummary> {
	readonly role: Role;
	readonly members: T[];
}

/** The cases of each role that has one in the order of the roles. */
function membersOf<T extends CaseSummary>(cases: readonly T[]) {
	return ROLES.reduce<RoleMembers<T>[]>((roles, role) => {
		const members = cases.filter(({ role: caseRole }) => caseRole === role);
		if (members.length > 0) roles.push({ role, members });
		return roles;
	}, []);
}

/** Each case counts equally, whatever its number of runs. */
export function summarizeSuite(conditions: readonly SuiteCondition[]) {
	const cases: Summary[] = [];
	const means: number[] = [];
	const excluded: string[] = [];
	for (const { id, summary } of conditions) {
		const { mean } = summary;
		if (typeof mean === 'undefined') {
			excluded.push(id);
		} else {
			cases.push(summary);
			means.push(mean);
		}
	}

	const depth = min(cases, ({ runs }) => runs) ?? 0;
	const suite: Writable<SuiteSummary> = {
		cases: cases.length,
		excluded,
		passAtK: ratesUpTo(cases, depth, 'passAtK'),
		passHatK: ratesUpTo(cases, depth, 'passHatK'),
	};
	const average = mean(means);
	if (typeof average !== 'undefined') suite.mean = average;
	return suite;
}

/** Average the Case rates already computed up to the shortest completed series. */
function ratesUpTo(cases: readonly Summary[], depth: number, key: 'passAtK' | 'passHatK') {
	return Array.from(
		{ length: depth },
		(_, index) => fsum(cases, entry => entry[key][index]) / cases.length,
	);
}
