import { fsum, mean, variance } from 'd3-array';

import type { Condition } from '#run/condition.ts';
import type { PlannedTurn } from '#run/plan/index.ts';

import { Evidence } from './evidence.ts';
import {
	detectable,
	MARGIN,
	newcombe,
	startFloor,
	unionOf,
	type Interval,
	type Pooled,
	type Tally,
} from './statistics.ts';

/** A role stops when the effect that it detects with 80% power is at most the margin. */
export const TARGET = MARGIN;

/** The runs per case that the waves of a role planned in each condition, also the ones that errored. */
interface PlannedWaves {
	readonly runs: number;
}

interface Reached extends PlannedWaves {
	readonly reason: 'reached';
}

/** The planned runs missed the target. `needed` is absent when no number of runs reaches it. */
interface FellShort extends PlannedWaves {
	readonly reason: 'fell-short';
	readonly needed?: number;
}

/** The role ran `maxRuns`. The interval predicts that `needed` runs per case reach the target. */
interface MaxRuns extends PlannedWaves {
	readonly reason: 'max-runs';
	readonly needed: number;
}

/** No number of runs reaches the target. Only more cases can. */
interface NeedsCases extends PlannedWaves {
	readonly reason: 'needs-cases';
}

/** How many runs the waves of a role planned and why they stopped. */
export type WaveStop = Reached | FellShort | MaxRuns | NeedsCases;

export type SizingReason = WaveStop['reason'];

/** The scores of the completed runs of one counted case. */
export interface SizedCase {
	readonly root?: PlannedTurn | undefined;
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
	/** The planner keeps the paired spread even when sibling changes cancel within a start. */
	readonly union: Interval;
	readonly shared: Interval | undefined;
	readonly between: number;
	readonly perRun: number;
	readonly plugin: number;
	readonly baseline: number;
}

/** The cases among `ids` with a completed run in each condition, the same cases that a verdict counts. */
export function sizedCasesOf(
	ids: Iterable<string>,
	runs: Iterable<SizedRun | InterruptedRun>,
	roots?: ReadonlyMap<string, PlannedTurn>,
) {
	interface Scores extends Record<Condition, number[]> {
		root?: PlannedTurn;
	}

	const scores = new Map<string, Scores>();
	for (const id of ids) {
		const entry: Scores = { baseline: [], plugin: [] };
		const root = roots?.get(id);
		if (typeof root !== 'undefined') entry.root = root;
		scores.set(id, entry);
	}

	for (const run of runs) {
		if (run.status === 'completed') scores.get(run.case)?.[run.condition].push(run.score);
	}

	return countedCases(scores.values());
}

/** Each Case needs completed Runs on both sides before the planner can use its variance. */
export function countedCases(scores: Iterable<SizedCase>) {
	const cases: SizedCase[] = [];
	for (const sized of scores) {
		if (sized.baseline.length > 0 && sized.plugin.length > 0) cases.push(sized);
	}
	return cases;
}

/**
 * The runs per case that a role plans after its first wave of `runs`. The role needs no second wave
 * when the planning interval already detects the target with 80% power. Otherwise the
 * second wave goes to the fewest runs whose predicted interval does, or else to `maxRuns`. The
 * decision is made once and reads the width of the interval, never the verdict: deciding again after
 * every wave would let the stop follow the estimate and inflate the false verdicts.
 */
export function plannedRuns(
	cases: readonly SizedCase[],
	{ runs, maxRuns }: Budget,
	selected = cases.length,
) {
	const spread = spreadOf(cases, selected);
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
	const spread = spreadOf(cases, cases.length, evidence);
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

/** Only predict more Runs when the starting points permit the target. */
function spreadOf(cases: readonly SizedCase[], selected: number, known?: Evidence) {
	if (cases.length < 2) return;

	const evidence =
		known ??
		new Evidence(
			cases.map(({ baseline, plugin, root }) => ({
				root,
				subject: tallyOf(plugin),
				reference: tallyOf(baseline),
			})),
		);

	const { recordings } = evidence;
	if (typeof recordings !== 'undefined' && recordings.largest > 1) {
		const starts = cases.length - recordings.cases + recordings.roots;
		if (startFloor({ groups: starts, largest: recordings.largest, selected }) > TARGET) return;
	}

	const { sample, shared, estimate, pooled, subject: plugin, reference: baseline } = evidence;
	if (typeof sample === 'undefined') throw new TypeError('Missing spread for two or more Cases.');

	const pluginRun = perRunOf(cases, 'plugin', plugin);
	const baselineRun = perRunOf(cases, 'baseline', baseline);

	// The noise that the runs of each case add to its difference at the runs that it completed.
	const noise = fsum(
		cases,
		({ plugin: pluginScores, baseline: baselineScores }) =>
			pluginRun / pluginScores.length + baselineRun / baselineScores.length,
	);

	return {
		cases: cases.length,
		estimate,
		union: unionOf(pooled, sample.interval, shared),
		shared,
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
	{ cases, critical, estimate, between, perRun, plugin, baseline, shared }: Spread,
	runs: number,
) {
	const total = cases * runs;
	return unionOf(
		newcombe(
			{ successes: plugin * total, runs: total },
			{ successes: baseline * total, runs: total },
		),
		around(estimate, critical * Math.sqrt((between + perRun / runs) / cases)),
		shared,
	);
}

/** The interval with endless runs: only the spread between the cases is left. */
function limitUnion({ cases, critical, estimate, between, plugin, baseline, shared }: Spread) {
	const difference = plugin - baseline;
	return unionOf(
		{ lower: difference, upper: difference },
		around(estimate, critical * Math.sqrt(between / cases)),
		shared,
	);
}

function around(center: number, half: number) {
	return { lower: center - half, upper: center + half } satisfies Interval;
}
