import type { Trigger } from '@ascendo/core';
import {
	isCounted,
	lastMessage,
	type AnsweredMessage,
	type ComparedCaseSummary,
	type ComparedRoleSummary,
	type ConditionResult,
	type ConditionSummary,
	type Flag,
	type GraderOutcome,
	type GraderSummary,
	type MeasuredSummary,
	type ScoredRun,
	type SuiteSummary,
	type Summary,
	type TriggerCount,
	type TriggerReading,
	type Role,
} from '@ascendo/reporter';
import hypergeometric from '@stdlib/stats-base-dists-hypergeometric-pmf';
import { fsum, mean, min } from 'd3-array';
import type { NonEmptyTuple, Writable } from 'type-fest';

import { byRole } from './roles.ts';
import { wilson } from './statistics.ts';
import { compareTriggers, triggerKey } from './triggers.ts';

export { byRole, compareTriggers, triggerKey, wilson };
export {
	judgedCases,
	readingsOf,
	type JudgedCase,
	type ReadCase,
	type ScheduledCase,
	type ReadRun,
} from './verdict/readings.ts';
export {
	CONFIDENCE,
	judgeAgainstBaseline,
	judgeAgainstPin,
	judgeRoles,
	limitedRoles,
	lowerBoundOf,
	pinVerdictOf,
	baselineVerdictOf,
	type Decision,
} from './verdict/index.ts';

/** A run or a grader passes only with a perfect score. */
const THRESHOLD = 1;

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
	/** What every plugin run should fire. */
	readonly triggers: TriggerExpectation;
}

/** Only Triggers of a `checked` kind can be unexpected. */
interface TriggerExpectation extends Pick<TriggerReading, 'checked'> {
	readonly expected: readonly Trigger[];
}

/** Both Conditions of a Case beside its definition. */
export interface ComparedCase<Definition extends CaseInput> {
	readonly definition: Definition;
	readonly summary: ComparedCaseSummary;
}

export function compareCases<Definition extends CaseInput>(
	runs: Iterable<ScoredRun>,
	cases: readonly Definition[],
) {
	const byCase = Map.groupBy(runs, ({ case: id }) => id);
	return cases.map((definition): ComparedCase<Definition> => {
		const { id, role, triggers } = definition;
		const { baseline: baselineRuns = [], plugin: pluginRuns = [] } = Object.groupBy(
			byCase.get(id) ?? [],
			({ condition }) => condition,
		);
		const baseline = summarizeRuns(baselineRuns, role);
		const plugin = summarizeRuns(pluginRuns, role);
		const summary: Writable<ComparedCaseSummary> = {
			id,
			role,
			baseline,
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
			flags: flagsOf(role, [baseline.summary, plugin.summary]),
		};
		const { mean } = plugin.summary;
		const { mean: from } = baseline.summary;
		if (typeof mean !== 'undefined' && typeof from !== 'undefined') {
			summary.difference = mean - from;
		}
		return { definition, summary };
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

/** Summarizes the counted runs of one condition of one case; `finished` counts the errored runs too. */
function summarizeRuns(finished: readonly ScoredRun[], role: Role) {
	let completed = 0;
	let blocked = 0;
	const scores: number[] = [];
	const graderScores = new Map<string, Writable<NonEmptyTuple<number>>>();
	const unavailable = new Map<string, number>();
	for (const { status, score, graders } of finished) {
		switch (status) {
			case 'completed':
				++completed;
				break;
			case 'blocked':
				++blocked;
				break;
			case 'errored':
				break;
		}
		if (!isCounted(status, role)) continue;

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
		completed,
		blocked,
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

/**
 * A Target is saturated when every Run of both Conditions passed. The Plugin cannot improve it. Any
 * other Run says that the Case still has something to show.
 */
function flagsOf(
	role: Role,
	conditions: readonly Pick<ConditionSummary, 'passes' | 'finished'>[],
): readonly Flag[] {
	switch (role) {
		case 'target':
			return conditions.every(({ passes, finished }) => finished > 0 && passes === finished)
				? [{ kind: 'SATURATED' }]
				: [];
		case 'canary':
			return [];
	}
}

export interface SuiteCondition {
	readonly id: string;
	readonly summary: Summary;
}

/** Both conditions of each role that has a case from the targets to the canaries. */
export function compareRoles(cases: readonly ComparedCaseSummary[]) {
	return byRole(cases)
		.map(
			([role, members]) =>
				({
					role,
					baseline: summarizeSuite(
						members.map(({ id, baseline }) => ({ id, summary: baseline.summary })),
					),
					plugin: summarizeSuite(
						members.map(({ id, plugin }) => ({ id, summary: plugin.summary })),
					),
				}) satisfies ComparedRoleSummary,
		)
		.toArray();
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
