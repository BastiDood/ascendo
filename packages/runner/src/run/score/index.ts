import type { Trigger } from '@ascendo/core';
import {
	isCounted,
	lastMessage,
	type AnsweredMessage,
	type CaseSummary,
	type ComparedCaseSummary,
	type ComparedRoleSummary,
	type ConditionResult,
	type ConditionSummary,
	type GraderOutcome,
	type GraderSummary,
	type MeasuredSummary,
	type ScoredRun,
	type SuiteSummary,
	type Summary,
	type TriggerCount,
	type TriggerReading,
} from '@ascendo/reporter';
import hypergeometric from '@stdlib/stats-base-dists-hypergeometric-pmf';
import { fsum, mean, min } from 'd3-array';
import type { NonEmptyTuple, Writable } from 'type-fest';

import type { Condition } from '#run/condition.ts';
import { compareTriggers, triggerKey } from '#run/invoked.ts';
import { ROLES, type Role } from '#run/role.ts';

import { differenceOf } from './evidence.ts';
import { wilson } from './statistics.ts';

export { CONFIDENCE, POWER, type Interval, type Tally } from './statistics.ts';
export { wilson };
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
	NON_REGRESSION,
	type JudgedCase,
	type RoleVerdict,
	type Verdict,
	VERDICTS,
} from './verdict.ts';

export type { CheckGrade, Flag, JudgeGrade, RoleSummary } from '@ascendo/reporter';
export type {
	CaseSummary,
	ComparedCaseSummary,
	ComparedRoleSummary,
	ConditionSummary,
	GraderOutcome,
	ScoredRun,
	SuiteSummary,
	TriggerReading,
	TriggerCount,
	MeasuredSummary,
};

/** A run or a grader passes only with a perfect score. */
const THRESHOLD = 1;

/** A target whose baseline mean score reaches this leaves the plugin no room to show a gain. */
const CEILING = 0.9;

export function scoreRun(outcomes: readonly GraderOutcome[]) {
	const zeroed = outcomes.some(({ zeroOnFailure, score }) => zeroOnFailure && score < THRESHOLD);
	const score = zeroed ? 0 : weightedMean(outcomes);
	return { score, passed: score >= THRESHOLD };
}

function weightedMean(outcomes: readonly GraderOutcome[]) {
	const weight = fsum(outcomes, ({ weight }) => weight);
	// Without weight, nothing showed that the run succeeded.
	return weight === 0 ? 0 : fsum(outcomes, ({ weight, score }) => weight * score) / weight;
}

export interface CaseInput {
	readonly id: string;
	readonly role: Role;
	/** The skills and agents of the plugin that every plugin run should fire. */
	readonly triggers: TriggerExpectation;
}

/** Only Triggers of a `checked` kind can be unexpected. */
interface TriggerExpectation extends Pick<TriggerReading, 'checked'> {
	readonly expected: readonly Trigger[];
}

/** Summarizes the plugin condition of each case and its triggers. */
export function summarizeCases(runs: Iterable<ScoredRun>, cases: readonly CaseInput[]) {
	const byCase = runsByCase(runs, 'plugin');
	return cases.map(({ id, role, triggers }) => {
		const pluginRuns = byCase.get(id) ?? [];
		const plugin = summarizeRuns(pluginRuns);
		return {
			id,
			role,
			plugin,
			triggers: readTriggers(
				// Only a completed Run received the message of the Case.
				pluginRuns.reduce<TriggerSample[]>((samples, run) => {
					if (run.status === 'completed') {
						const { triggers } = lastMessage(run);
						samples.push({ score: run.score, triggers });
					}
					return samples;
				}, []),
				triggers,
			),
			flags: [],
		} satisfies CaseSummary;
	});
}

/** A Run that could fire a Trigger. */
interface TriggerSample extends Pick<ScoredRun, 'score'>, Pick<AnsweredMessage, 'triggers'> {}

interface FiredTrigger {
	readonly trigger: Trigger;
	readonly samples: TriggerSample[];
}

/** Counts the Sessions that fired each Trigger. Each of them lists a Trigger once. */
function readTriggers(
	samples: readonly TriggerSample[],
	{ checked, expected }: TriggerExpectation,
) {
	const seen = new Map<string, FiredTrigger>();
	for (const sample of samples) {
		for (const trigger of sample.triggers) {
			seen.getOrInsertComputed(triggerKey(trigger), () => ({
				trigger,
				samples: [],
			})).samples.push(sample);
		}
	}

	const listed = new Set<string>();
	const wanted = expected.map(trigger => {
		const key = triggerKey(trigger);
		listed.add(key);
		const entry = seen.get(key);
		return triggerCount(trigger, samples, new Set(entry?.samples));
	});

	return {
		runs: samples.length,
		checked,
		expected: wanted,
		unexpected: seen
			.entries()
			.filter(([key, { trigger }]) => checked.includes(trigger.kind) && !listed.has(key))
			.map(([, { trigger, samples: fired }]) =>
				triggerCount(trigger, samples, new Set(fired)),
			)
			.toArray()
			.sort(compareTriggers),
	} satisfies TriggerReading;
}

function triggerCount(
	{ plugin, kind, name }: Trigger,
	samples: readonly TriggerSample[],
	fired: ReadonlySet<TriggerSample>,
) {
	const result: Writable<TriggerCount> = { plugin, kind, name, fired: fired.size };
	const firedMean = mean(fired, ({ score }) => score);
	const skippedMean = mean(samples, sample => (fired.has(sample) ? null : sample.score));
	if (typeof firedMean !== 'undefined') result.firedMean = firedMean;
	if (typeof skippedMean !== 'undefined') result.skippedMean = skippedMean;
	return result;
}

/** Adds the baseline condition to each case. It also adds the difference of the means and the `SATURATED` flag. */
export function compareCases(runs: Iterable<ScoredRun>, cases: readonly CaseSummary[]) {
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

/** Summarizes the counted runs of one condition of one case; `finished` counts the errored runs too. */
function summarizeRuns(finished: readonly ScoredRun[]) {
	const scores: number[] = [];
	const graderScores = new Map<string, Writable<NonEmptyTuple<number>>>();
	const unavailable = new Map<string, number>();
	for (const { status, score, graders } of finished) {
		if (!isCounted(status)) continue;

		scores.push(score);
		for (const grader of graders) {
			const { id, score } = grader;

			if (grader.kind === 'check' && grader.value === null) {
				const count = unavailable.get(id) ?? 0;
				unavailable.set(id, count + 1);
			}

			const previous = graderScores.get(id);
			if (typeof previous === 'undefined') graderScores.set(id, [score]);
			else previous.push(score);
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
			.map(([id, own]) => {
				const result: Writable<GraderSummary> = { id, summary: summarize(own) };
				const count = unavailable.get(id);
				if (typeof count !== 'undefined') result.unavailable = count;
				return result;
			})
			.toArray(),
	} satisfies ConditionResult;
}

export function summarize(scores: NonEmptyTuple<number>): MeasuredSummary;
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
export function summarizeSuite(conditions: Iterable<SuiteCondition>) {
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
		passAtK: ratesUpTo(depth, 'passAtK', cases),
		passHatK: ratesUpTo(depth, 'passHatK', cases),
	};
	const average = mean(means);
	if (typeof average !== 'undefined') suite.mean = average;
	return suite;
}

/** Average the Case rates already computed up to the shortest series. */
function ratesUpTo(depth: number, key: 'passAtK' | 'passHatK', cases: readonly Summary[]) {
	return Array.from(
		{ length: depth },
		(_, index) => fsum(cases, entry => entry[key][index]) / cases.length,
	);
}
