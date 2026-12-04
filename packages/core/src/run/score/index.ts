import { fsum, mean, min } from 'd3-array';
import type { Writable } from 'type-fest';

import type { Trigger } from '#contract/grade.ts';
import { compareCodeUnits } from '#order.ts';
import { triggerName } from '#run/agent/invoked.ts';
import type { Condition } from '#run/condition.ts';
import type { Verdict as JudgeVerdict } from '#run/grade/judge.ts';
import { ROLES, type Role } from '#run/role.ts';

import { wilson, type Interval } from './statistics.ts';
import { differenceOf } from './verdict.ts';

export { CONFIDENCE, POWER, wilson, type Interval, type Tally } from './statistics.ts';
export {
	DEFAULT_MAX_RUNS,
	FIRST_WAVE,
	plannedRuns,
	reasonOf,
	sizedCasesOf,
	tallyOf,
	TARGET,
	type SizedCase,
	type SizedRun,
	type SizingReason,
} from './sizing.ts';
export {
	hypothesisOf,
	judgeRoles,
	NON_REGRESSION,
	type JudgedCase,
	type RoleVerdict,
	type Verdict,
	VERDICTS,
} from './verdict.ts';

interface Graded {
	/** The file name of the grader. */
	readonly id: string;
	readonly weight: number;
	readonly required: boolean;
	readonly score: number;
	/** The score or the votes came from the store. */
	readonly reused: boolean;
}

/** The outcome of a `.ts` grader, which may explain its score in a rationale. */
export interface CheckGrade extends Graded {
	readonly rationale?: string;
	readonly votes?: never;
}

/** The outcome of a judge: each vote with its reason, in order. */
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
	const failsRequirement = outcomes.some(({ required, score }) => required && score < 1);
	const score = failsRequirement ? 0 : weightedMean(outcomes);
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
 * The suite aggregates of the plugin condition of one role. Targets must gain and canaries must hold, so the
 * aggregates of the two never mix.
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

export interface GraderSummary {
	readonly id: string;
	readonly summary: Summary;
}

export interface ConditionResult {
	readonly summary: ConditionSummary;
	readonly graders: readonly GraderSummary[];
}

export interface TriggerCount extends Trigger {
	readonly fired: number;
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

/** Summarizes the plugin condition of each case, with its triggers. */
export function summarizeCases(cases: readonly CaseInput[], runs: Iterable<ScoredRun>) {
	const byCase = runsByCase(runs, 'plugin');
	return cases.map(({ id, role, triggers }) => {
		const pluginRuns = byCase.get(id) ?? [];
		const plugin = summarizeRuns(pluginRuns);
		const reading = readTriggers(pluginRuns, triggers);
		return {
			id,
			role,
			plugin,
			triggers: reading,
			flags: missed(reading.expected, plugin.summary.runs) ? ['MISSED'] : [],
		} satisfies CaseSummary;
	});
}

function readTriggers(runs: readonly ScoredRun[], expected: readonly Trigger[]) {
	const counts = new Map<string, TriggerCount>();
	for (const { status, triggers } of runs) {
		if (!isCompleted(status)) continue;

		for (const { plugin, name } of triggers) {
			const key = triggerName({ plugin, name });
			const counted = counts.get(key);
			const fired = typeof counted === 'undefined' ? 1 : counted.fired + 1;
			counts.set(key, { plugin, name, fired });
		}
	}

	const listed = new Set(expected.map(trigger => triggerName(trigger)));
	return {
		expected: expected.map(({ plugin, name }) => {
			const counted = counts.get(triggerName({ plugin, name }));
			return { plugin, name, fired: typeof counted === 'undefined' ? 0 : counted.fired };
		}),
		unexpected: counts
			.entries()
			.filter(([key]) => !listed.has(key))
			.toArray()
			.sort(([a], [b]) => compareCodeUnits(a, b))
			.map(([, count]) => count),
	} satisfies TriggerReading;
}

function missed(expected: TriggerReading['expected'], completed: number) {
	return expected.some(({ fired }) => fired < completed);
}

/** Adds the baseline condition to each case, with the difference of the means and the `SATURATED` flag. */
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
	const graderScores = new Map<string, number[]>();
	for (const { status, score, graders } of finished) {
		if (!isCompleted(status)) continue;

		scores.push(score);
		for (const { id, score: own } of graders) {
			graderScores.getOrInsertComputed(id, () => []).push(own);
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
		graders: Array.from(graderScores, ([id, own]) => ({ id, summary: summarize(own) })),
	} satisfies ConditionResult;
}

/** Only a completed run counts; an errored session may have stopped before its triggers and graders. */
function isCompleted(status: ScoredRun['status']) {
	return status === 'completed';
}

export function summarize(scores: readonly number[]) {
	const runs = scores.length;
	const { length: passes } = scores.filter(score => score >= THRESHOLD);
	const total = fsum(scores);

	const summary: Writable<Summary> = {
		runs,
		passes,
		total,
		passAtK: Array.from({ length: runs }, (_, index) =>
			passAtK({ runs, passes, k: index + 1 }),
		),
		passHatK: Array.from({ length: runs }, (_, index) =>
			passHatK({ runs, passes, k: index + 1 }),
		),
	};
	if (runs > 0) summary.mean = total / runs;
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

/** The plugin condition of each role that has a case, from the targets to the canaries. */
export function summarizeRoles(cases: readonly CaseSummary[]) {
	return membersOf(cases).map(
		({ role, members }) =>
			({
				role,
				plugin: summarizeSuite(
					members.map(({ id, plugin }) => ({ id, summary: plugin.summary })),
				),
			}) satisfies RoleSummary,
	);
}

/** Both conditions of each role that has a case, from the targets to the canaries. */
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

/** The cases of each role that has one, in the order of the roles. */
function membersOf<T extends CaseSummary>(cases: readonly T[]) {
	return ROLES.flatMap(role => {
		const members = cases.filter(({ role: caseRole }) => caseRole === role);
		return members.length === 0 ? [] : [{ role, members }];
	});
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
		passAtK: ratesUpTo(cases, depth, passAtK),
		passHatK: ratesUpTo(cases, depth, passHatK),
	};
	const average = mean(means);
	if (typeof average !== 'undefined') suite.mean = average;
	return suite;
}

/** The mean rate over the cases for each k up to `depth`, the fewest runs of any case, so that `cases` is never empty. */
function ratesUpTo(cases: readonly Summary[], depth: number, rate: typeof passAtK) {
	return Array.from(
		{ length: depth },
		(_, index) =>
			fsum(cases, ({ runs, passes }) => rate({ runs, passes, k: index + 1 })) / cases.length,
	);
}

/** The unbiased estimator of Chen et al. (2021), as a product so that no binomial coefficient overflows. */
function passAtK({ runs, passes, k }: PassSample) {
	if (runs - passes < k) return 1;

	let fail = 1;
	for (let i = runs - passes + 1; i <= runs; ++i) fail *= 1 - k / i;
	return 1 - fail;
}

/** C(passes, k) / C(runs, k), as a product so that no binomial coefficient overflows. */
function passHatK({ runs, passes, k }: PassSample) {
	if (passes < k) return 0;

	let pass = 1;
	for (let i = 0; i < k; ++i) pass *= (passes - i) / (runs - i);
	return pass;
}

interface PassSample {
	readonly runs: number;
	readonly passes: number;
	readonly k: number;
}
