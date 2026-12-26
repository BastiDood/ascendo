import { isCounted, type FinishedRun, type WaveStop } from '@ascendo/reporter';
import { fsum, mean, variance } from 'd3-array';

import type { Condition } from '#run/condition.ts';

import { Evidence, isComparable } from './evidence.ts';
import {
	detectable,
	MARGIN,
	newcombe,
	unionOf,
	type Interval,
	type Pooled,
	type Tally,
} from './statistics.ts';

/** A role stops when the effect that it detects with 80% power is at most the margin. */
export const TARGET = MARGIN;

export type { SizingReason } from '@ascendo/reporter';
export type { WaveStop };

/** The scores of the counted runs of one case. */
export interface SizedCase {
	readonly baseline: readonly number[];
	readonly plugin: readonly number[];
}

/** A run as the planner reads it. */
export interface SizedRun {
	readonly case: string;
	readonly condition: Condition;
	readonly status: FinishedRun['status'];
	readonly score: number;
}

/** A run that a stop interrupted has no score. */
interface InterruptedRun {
	readonly status: 'interrupted';
}

interface Budget {
	/** The planned runs of each case in each condition. */
	readonly runs: number;
	readonly maxRuns: number;
}

/** The variance of the differences, split into the spread between the cases and the noise of one run. */
interface Spread {
	readonly cases: number;
	readonly critical: number;
	readonly estimate: number;
	readonly union: Interval;
	readonly between: number;
	readonly perRun: number;
	readonly plugin: number;
	readonly baseline: number;
}

/** The cases among `ids` with a counted run in each condition, the same cases that a verdict counts. */
export function sizedCasesOf(ids: Iterable<string>, runs: Iterable<SizedRun | InterruptedRun>) {
	const scores = new Map<string, Record<Condition, number[]>>();
	for (const id of ids) scores.set(id, { baseline: [], plugin: [] });

	for (const run of runs) {
		if (run.status === 'interrupted' || !isCounted(run.status)) continue;
		scores.get(run.case)?.[run.condition].push(run.score);
	}

	return countedCases(scores.values());
}

/** Each Case needs counted Runs on both sides before the planner can use its variance. */
export function countedCases(scores: Iterable<SizedCase>) {
	const cases: SizedCase[] = [];
	for (const sized of scores) {
		const { baseline, plugin } = sized;
		const subject = { runs: plugin.length };
		if (isComparable({ subject, reference: { runs: baseline.length } })) cases.push(sized);
	}
	return cases;
}

/**
 * The runs per case that a role plans after its first wave of `runs`. The role needs no second wave
 * when the planning interval already detects the target with 80% power. Otherwise, the
 * second wave goes to the fewest runs whose predicted interval does, or else to `maxRuns`. The
 * decision is made once and reads the width of the interval, never the verdict: deciding again after
 * every wave would let the stop follow the estimate and inflate the false verdicts.
 */
export function plannedRuns(cases: readonly SizedCase[], { runs, maxRuns }: Budget) {
	const spread = spreadOf(cases);
	if (typeof spread === 'undefined') return runs;
	if (detectable(spread.union, spread.estimate) <= TARGET) return runs;

	for (let next = runs + 1; next <= maxRuns; ++next) {
		if (detectable(predictedUnion(spread, next), spread.estimate) <= TARGET) return next;
	}
	// A first wave estimates the spread between the cases too roughly to give up on more runs. A role
	// that misses the target thus spends its runs up to the limit. The observed interval can still widen.
	return Math.max(runs, maxRuns);
}

/**
 * Why the waves of a role stopped, read after its last wave: it reached the target, the planned runs
 * fell short of it, or it ran `maxRuns` and names what would help. A role that missed the target
 * names the runs per case that would reach it, when any number of runs would.
 */
export function waveStopOf(
	cases: readonly SizedCase[],
	{ runs, maxRuns }: Budget,
	evidence?: Evidence,
): WaveStop {
	const spread = spreadOf(cases, evidence);
	if (typeof spread === 'undefined') return { runs, reason: 'needs-cases' };
	if (detectable(spread.union, spread.estimate) <= TARGET) return { runs, reason: 'reached' };

	const needed = neededRuns(spread, runs);

	if (runs < maxRuns) {
		return typeof needed === 'undefined'
			? { runs, reason: 'fell-short' }
			: { runs, reason: 'fell-short', needed };
	}
	return typeof needed === 'undefined'
		? { runs, reason: 'needs-cases' }
		: { runs, reason: 'max-runs', needed };
}

/**
 * The fewest runs per case above `runs` whose predicted interval detects the target. It is absent
 * when no safe integer does. The predicted interval only narrows with more runs. The search thus
 * doubles the runs until they reach the target. It then halves the gap.
 */
function neededRuns(spread: Spread, runs: number) {
	// With endless runs, only the spread between the cases is left.
	if (detectable(limitUnion(spread), spread.estimate) > TARGET) return;

	let missed = runs;
	let reached = 2 * runs;
	while (detectable(predictedUnion(spread, reached), spread.estimate) > TARGET) {
		if (reached > Number.MAX_SAFE_INTEGER / 2) return;
		missed = reached;
		reached *= 2;
	}

	while (reached - missed > 1) {
		const middle = Math.floor((missed + reached) / 2);
		if (detectable(predictedUnion(spread, middle), spread.estimate) <= TARGET) reached = middle;
		else missed = middle;
	}
	return reached;
}

/** One case has no spread to measure. */
function spreadOf(cases: readonly SizedCase[], known?: Evidence) {
	if (cases.length < 2) return;

	const evidence =
		known ??
		new Evidence(
			cases.map(({ baseline, plugin }) => ({
				subject: tallyOf(plugin),
				reference: tallyOf(baseline),
			})),
		);

	const { sample, estimate, pooled, subject: plugin, reference: baseline } = evidence;
	if (typeof sample === 'undefined') throw new TypeError('Missing spread for two or more Cases.');

	const pluginRun = perRunOf(cases, 'plugin', plugin);
	const baselineRun = perRunOf(cases, 'baseline', baseline);

	// The noise that the runs of each case add to its difference at its counted runs.
	const noise = fsum(
		cases,
		({ plugin, baseline }) => pluginRun / plugin.length + baselineRun / baseline.length,
	);

	return {
		cases: cases.length,
		estimate,
		union: unionOf(pooled, sample.interval),
		critical: sample.critical,
		between: Math.max(0, sample.spread - noise / cases.length),
		perRun: pluginRun + baselineRun,
		plugin: plugin.successes / plugin.runs,
		baseline: baseline.successes / baseline.runs,
	} satisfies Spread;
}

/** The tally of the scores of one case in one condition as a verdict reads it. */
export function tallyOf(scores: readonly number[]) {
	return { runs: scores.length, total: fsum(scores) } satisfies Tally;
}

/**
 * The variance of one run score in one condition: the mean sample variance of the cases with two
 * runs or more. Without such a case, the bound μ(1 - μ) of a score in [0, 1] with the pooled mean μ.
 */
function perRunOf(cases: Iterable<SizedCase>, condition: Condition, { successes, runs }: Pooled) {
	const rate = successes / runs;
	// The mean leaves out a case with one run, whose variance is undefined.
	return mean(cases, sized => variance(sized[condition])) ?? rate * (1 - rate);
}

/** The interval at `runs` per case with the rate of each condition and the spread held. */
function predictedUnion(
	{ cases, critical, estimate, between, perRun, plugin, baseline }: Spread,
	runs: number,
) {
	const total = cases * runs;
	return unionOf(
		newcombe(
			{ successes: plugin * total, runs: total },
			{ successes: baseline * total, runs: total },
		),
		around(estimate, critical * Math.sqrt((between + perRun / runs) / cases)),
	);
}

/** The interval with endless runs: only the spread between the cases is left. */
function limitUnion({ cases, critical, estimate, between, plugin, baseline }: Spread) {
	const difference = plugin - baseline;
	return unionOf(
		{ lower: difference, upper: difference },
		around(estimate, critical * Math.sqrt(between / cases)),
	);
}

function around(center: number, half: number) {
	return { lower: center - half, upper: center + half } satisfies Interval;
}
