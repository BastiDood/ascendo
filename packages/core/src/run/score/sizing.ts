import { fsum, mean, variance } from 'd3-array';

import type { Condition } from '#run/condition.ts';

import {
	detectable,
	newcombe,
	pairedHalfWidth,
	unionOf,
	type Interval,
	type Pooled,
	type Tally,
} from './statistics.ts';
import { MARGIN, unionInterval } from './verdict.ts';

/** The runs of each case in each condition that the first wave of `full` plans: the usual trial count of skill benchmarks, which estimates the noise of a case well enough to size the next wave. */
export const FIRST_WAVE = 3;

/** The most runs of each case in each condition that the waves of a role plan, unless `+config.ts` sets `maxRuns`. */
export const DEFAULT_MAX_RUNS = 10;

/** A role stops when the effect that it detects with 80% power is at most the margin. */
export const TARGET = MARGIN;

export type SizingReason = 'reached' | 'fell-short' | 'max-runs' | 'needs-cases';

/** The scores of the completed runs of one counted case. */
export interface SizedCase {
	readonly baseline: readonly number[];
	readonly plugin: readonly number[];
}

/** A run as the planner reads it. */
export interface SizedRun {
	readonly case: string;
	readonly condition: Condition;
	readonly status: 'completed' | 'errored';
	readonly score: number;
}

/** Run another wave up to `runs` per case. */
export interface Wave {
	readonly kind: 'wave';
	readonly runs: number;
}

export interface Stop {
	readonly kind: 'stop';
	readonly reason: SizingReason;
}

export type Decision = Wave | Stop;

interface Budget {
	/** The planned runs of each case in each condition. */
	readonly runs: number;
	readonly maxRuns: number;
}

/** The variance of the differences, split into the spread between the cases and the noise of one run. */
interface Spread {
	readonly cases: number;
	readonly estimate: number;
	/** The union interval of the verdict on the same cases. */
	readonly union: Interval;
	readonly between: number;
	readonly perRun: number;
	readonly plugin: Pooled;
	readonly baseline: Pooled;
}

/** The cases among `ids` with a completed run in each condition, the same cases that a verdict counts. */
export function sizedCasesOf(ids: readonly string[], runs: readonly SizedRun[]) {
	return ids.flatMap(id => {
		const completed = runs.filter(run => run.case === id && run.status === 'completed');
		const baseline = scoresIn(completed, 'baseline');
		const plugin = scoresIn(completed, 'plugin');
		return baseline.length === 0 || plugin.length === 0
			? []
			: [{ baseline, plugin } satisfies SizedCase];
	});
}

function scoresIn(runs: readonly SizedRun[], condition: Condition) {
	return runs.flatMap(run => (run.condition === condition ? [run.score] : []));
}

/**
 * Whether a role needs a second wave after its first, and of how many runs per case. The role stops
 * when the union interval of its verdict already detects the target with 80% power. Otherwise the
 * second wave goes to the fewest runs whose predicted interval does, or else to `maxRuns`. The
 * decision is made once and reads the width of the interval, never the verdict: deciding again after
 * every wave would let the stop follow the estimate and inflate the false verdicts.
 */
export function decide(cases: readonly SizedCase[], { runs, maxRuns }: Budget): Decision {
	const spread = spreadOf(cases);
	if (typeof spread === 'undefined') return { kind: 'stop', reason: 'needs-cases' };
	if (detectable(spread.union, spread.estimate) <= TARGET) {
		return { kind: 'stop', reason: 'reached' };
	}

	for (let next = runs + 1; next <= maxRuns; ++next) {
		if (detectable(predictedUnion(spread, next), spread.estimate) <= TARGET) {
			return { kind: 'wave', runs: next };
		}
	}
	// A first wave estimates the spread between the cases too roughly to give up on more runs, so a
	// role that misses the target spends its runs up to the limit, which only narrows the interval.
	return runs < maxRuns
		? { kind: 'wave', runs: maxRuns }
		: { kind: 'stop', reason: limitReasonOf(spread) };
}

/**
 * Why the waves of a role stopped, read after its last wave: it reached the target, the planned runs
 * fell short of it, or it ran `maxRuns` and names what would help.
 */
export function reasonOf(cases: readonly SizedCase[], { runs, maxRuns }: Budget): SizingReason {
	const spread = spreadOf(cases);
	if (typeof spread === 'undefined') return 'needs-cases';
	if (detectable(spread.union, spread.estimate) <= TARGET) return 'reached';
	return runs < maxRuns ? 'fell-short' : limitReasonOf(spread);
}

/** At `maxRuns`: more runs would reach the target, or only the spread between the cases is left. */
function limitReasonOf(spread: Spread) {
	return detectable(limitUnion(spread), spread.estimate) <= TARGET ? 'max-runs' : 'needs-cases';
}

/** The paired interval needs two cases, so one case has no spread. */
function spreadOf(cases: readonly SizedCase[]) {
	const counted = cases.map(({ baseline, plugin }) => ({
		subject: tallyOf(plugin),
		reference: tallyOf(baseline),
	}));
	const {
		differences,
		estimate,
		union,
		subject: plugin,
		reference: baseline,
	} = unionInterval(counted);
	const observed = variance(differences);
	if (typeof observed === 'undefined') return;

	const pluginRun = perRunOf(
		cases.map(({ plugin: scores }) => scores),
		plugin,
	);
	const baselineRun = perRunOf(
		cases.map(({ baseline: scores }) => scores),
		baseline,
	);
	// The noise that the runs of each case add to its difference, at the runs that it completed.
	const noise = fsum(
		cases,
		({ plugin: pluginScores, baseline: baselineScores }) =>
			pluginRun / pluginScores.length + baselineRun / baselineScores.length,
	);
	return {
		cases: cases.length,
		estimate,
		union,
		between: Math.max(0, observed - noise / cases.length),
		perRun: pluginRun + baselineRun,
		plugin,
		baseline,
	} satisfies Spread;
}

/** The tally of the scores of one case in one condition, as a verdict reads it. */
export function tallyOf(scores: readonly number[]) {
	return { runs: scores.length, total: fsum(scores) } satisfies Tally;
}

/**
 * The variance of one run score in one condition: the mean sample variance of the cases with two
 * runs or more. Without such a case, the bound μ(1 − μ) of a score in [0, 1] with the pooled mean μ.
 */
function perRunOf(scores: readonly (readonly number[])[], { successes, runs }: Pooled) {
	const spreads = scores.flatMap(each => {
		const spread = variance(each);
		return typeof spread === 'undefined' ? [] : [spread];
	});
	const rate = successes / runs;
	return mean(spreads) ?? rate * (1 - rate);
}

/** The interval at `runs` per case, with the rate of each condition and the spread held. */
function predictedUnion(spread: Spread, runs: number) {
	const { cases, estimate, between, perRun, plugin, baseline } = spread;
	return unionOf(
		newcombe(scaled(plugin, cases * runs), scaled(baseline, cases * runs)),
		around(estimate, pairedHalfWidth(between + perRun / runs, cases)),
	);
}

function scaled({ successes, runs }: Pooled, to: number) {
	return { successes: (successes / runs) * to, runs: to } satisfies Pooled;
}

/** The interval with endless runs: only the spread between the cases is left. */
function limitUnion({ cases, estimate, between, plugin, baseline }: Spread) {
	const difference = plugin.successes / plugin.runs - baseline.successes / baseline.runs;
	return unionOf(
		{ lower: difference, upper: difference },
		around(estimate, pairedHalfWidth(between, cases)),
	);
}

function around(center: number, half: number) {
	return { lower: center - half, upper: center + half } satisfies Interval;
}
