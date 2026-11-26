import type { Writable } from 'type-fest';

import { compareCodeUnits } from '#order.ts';
import type { Arm } from '#run/arm.ts';

import { classify, type TaskClass } from './classify.ts';

export { severityOf, type TaskClass } from './classify.ts';

export interface GraderOutcome {
	readonly id: string;
	readonly weight: number;
	readonly required: boolean;
	readonly score: number;
	readonly rationale?: string;
}

/** A run or a grader passes only with a perfect score. */
const THRESHOLD = 1;

export function scoreRun(outcomes: readonly GraderOutcome[]) {
	const failsRequirement = outcomes.some(({ required, score }) => required && score < 1);
	const score = failsRequirement ? 0 : weightedMean(outcomes);
	return { score, passed: score >= THRESHOLD };
}

function weightedMean(outcomes: readonly GraderOutcome[]) {
	const weight = outcomes.reduce((total, { weight }) => total + weight, 0);
	// Without weight, nothing showed that the run succeeded.
	if (weight === 0) return 0;

	const sum = outcomes.reduce((total, { weight, score }) => total + weight * score, 0);
	return sum / weight;
}

export interface Summary {
	readonly runs: number;
	readonly passes: number;
	/** Absent without a usable run, which no score could stand for. */
	readonly mean?: number;
	readonly passAtK: readonly number[];
	readonly passHatK: readonly number[];
}

export interface SuiteSummary {
	/** The tasks with at least one usable run, which the aggregates count. */
	readonly tasks: number;
	/** The tasks without a usable run, which would otherwise count as a 0 that no run produced. */
	readonly excluded: readonly string[];
	/** Absent when no task has a usable run. */
	readonly mean?: number;
	readonly passAtK: readonly number[];
	readonly passHatK: readonly number[];
}

export interface ArmSummary extends Summary {
	readonly finished: number;
}

export interface GraderSummary {
	readonly id: string;
	readonly summary: Summary;
}

export interface ArmResult {
	readonly summary: ArmSummary;
	readonly graders: readonly GraderSummary[];
}

export interface TriggerCount {
	readonly name: string;
	readonly fired: number;
}

export interface TriggerReading {
	readonly runs: number;
	readonly expected: readonly TriggerCount[];
	readonly unexpected: readonly TriggerCount[];
}

export interface Ablation {
	readonly baseline: ArmResult;
	readonly class: TaskClass;
}

export interface TaskSummary {
	readonly id: string;
	readonly plugin: ArmResult;
	readonly triggers: TriggerReading;
	readonly ablation?: Ablation;
}

export interface AblatedTaskSummary extends TaskSummary {
	readonly ablation: Ablation;
}

export type ClassCounts = Readonly<Record<TaskClass, number>>;

export interface SuiteAblation {
	readonly baseline: SuiteSummary;
	readonly classes: ClassCounts;
}

export interface ScoredRun {
	readonly task: string;
	readonly arm: Arm;
	/** A run counts only when it completed without session errors and fired every expected trigger. */
	readonly usable: boolean;
	readonly score: number;
	readonly graders: readonly GraderOutcome[];
	/** The skills and agents of the plugin that fired; empty in the baseline arm. */
	readonly triggers: readonly string[];
}

export interface TaskInput {
	readonly id: string;
	/** The skills and agents of the plugin that every counted run must fire. */
	readonly triggers: readonly string[];
}

export function summarizeTasks(tasks: readonly TaskInput[], runs: readonly ScoredRun[]) {
	return tasks.map(({ id, triggers }) => {
		const plugin = runsOf(runs, id, 'plugin');
		return {
			id,
			plugin: summarizeRuns(plugin),
			triggers: readTriggers(plugin, triggers),
		} satisfies TaskSummary;
	});
}

function readTriggers(runs: readonly ScoredRun[], expected: readonly string[]) {
	const counts = new Map<string, number>();
	for (const { triggers } of runs) {
		for (const name of triggers) counts.set(name, (counts.get(name) ?? 0) + 1);
	}

	const listed = new Set(expected);
	return {
		runs: runs.length,
		expected: expected.map(name => ({ name, fired: counts.get(name) ?? 0 })),
		unexpected: counts
			.entries()
			.filter(([name]) => !listed.has(name))
			.map(([name, fired]) => ({ name, fired }))
			.toArray()
			.sort(({ name: a }, { name: b }) => compareCodeUnits(a, b)),
	} satisfies TriggerReading;
}

/** Classifies each task against its baseline runs, and summarizes the baseline of the suite. */
export function ablate(tasks: readonly TaskSummary[], runs: readonly ScoredRun[]) {
	const ablated = tasks.map(({ id, plugin, triggers }) => {
		const baseline = summarizeRuns(runsOf(runs, id, 'baseline'));
		const ablation = { baseline, class: classify(plugin.summary, baseline.summary) };
		return { id, plugin, triggers, ablation } satisfies AblatedTaskSummary;
	});

	const suite = {
		baseline: summarizeSuite(
			ablated.map(({ id, ablation: { baseline } }) => ({ id, summary: baseline.summary })),
		),
		classes: countClasses(ablated.map(({ ablation }) => ablation.class)),
	} satisfies SuiteAblation;

	return { tasks: ablated, suite };
}

function summarizeRuns(runs: readonly ScoredRun[]) {
	const usable = runs.filter(({ usable: isUsable }) => isUsable);
	const graders = Map.groupBy(
		usable.flatMap(({ graders: outcomes }) => outcomes),
		({ id: grader }) => grader,
	);

	const summary = summarize(usable.map(({ score }) => score));
	return {
		summary: { ...summary, finished: runs.length },
		graders: graders
			.entries()
			.map(([grader, outcomes]) => {
				const graderScores = outcomes.map(({ score }) => score);
				return { id: grader, summary: summarize(graderScores) };
			})
			.toArray(),
	};
}

export function summarize(scores: readonly number[]) {
	const runs = scores.length;
	const { length: passes } = scores.filter(score => score >= THRESHOLD);

	const summary: Writable<Summary> = {
		runs,
		passes,
		passAtK: Array.from({ length: runs }, (_, index) =>
			passAtK({ runs, passes, k: index + 1 }),
		),
		passHatK: Array.from({ length: runs }, (_, index) =>
			passHatK({ runs, passes, k: index + 1 }),
		),
	};
	if (runs > 0) summary.mean = sumOf(scores) / runs;
	return summary;
}

function runsOf(runs: readonly ScoredRun[], id: string, arm: Arm) {
	return runs.filter(run => run.task === id && run.arm === arm);
}

export interface SuiteArm {
	readonly id: string;
	readonly summary: Summary;
}

/** Each task counts equally, whatever its number of runs. */
export function summarizeSuite(arms: readonly SuiteArm[]) {
	const tasks: Summary[] = [];
	const means: number[] = [];
	const excluded: string[] = [];
	for (const { id, summary } of arms) {
		const { mean } = summary;
		if (typeof mean === 'undefined') {
			excluded.push(id);
		} else {
			tasks.push(summary);
			means.push(mean);
		}
	}

	const depth = tasks.length === 0 ? 0 : Math.min(...tasks.map(({ runs }) => runs));
	const suite: Writable<SuiteSummary> = {
		tasks: tasks.length,
		excluded,
		passAtK: ratesUpTo(tasks, depth, passAtK),
		passHatK: ratesUpTo(tasks, depth, passHatK),
	};
	if (means.length > 0) suite.mean = sumOf(means) / means.length;
	return suite;
}

/** The mean rate over the tasks for each k up to `depth`, the fewest runs of any task, so that `tasks` is never empty. */
function ratesUpTo(tasks: readonly Summary[], depth: number, rate: typeof passAtK) {
	return Array.from(
		{ length: depth },
		(_, index) =>
			sumOf(tasks.map(({ runs, passes }) => rate({ runs, passes, k: index + 1 }))) /
			tasks.length,
	);
}

function sumOf(values: readonly number[]) {
	return values.reduce((total, value) => total + value, 0);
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

/** Counts each class, from the most severe to the least severe. */
function countClasses(classes: readonly TaskClass[]) {
	const counts = {
		REGRESSION: 0,
		FLAKY: 0,
		INCONCLUSIVE: 0,
		INERT: 0,
		IMPROVEMENT: 0,
		DECISIVE: 0,
	} satisfies ClassCounts;
	for (const taskClass of classes) ++counts[taskClass];
	return counts;
}

interface PassSample {
	readonly runs: number;
	readonly passes: number;
	readonly k: number;
}
