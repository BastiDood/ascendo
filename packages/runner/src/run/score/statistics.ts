import tQuantile from '@stdlib/stats-base-dists-t-quantile';
import { Adder, variance } from 'd3-array';

/** How much lower than its reference the mean score of a canary, or of any role against the pin, may be while it holds. */
export const MARGIN = 0.1;

/** The confidence of every interval of the report. */
export const CONFIDENCE = 0.95;

const TAIL = (1 - CONFIDENCE) / 2;
const UPPER = 1 - TAIL;

// Evaluate sqrt(2) * erfinv(CONFIDENCE) at exactly 0.95 before rounding to binary64.
const Z = 1.9599639845400543;

/** The power at which a verdict reports its detectable effect and at which a role of `full` detects its target. */
export const POWER = 0.8;

// Evaluate sqrt(2) * erfinv(2 * POWER - 1) at exactly 0.80 before rounding to binary64.
const Z_POWER = 0.8416212335729142;

const DETECTABLE_FACTOR = 1 + Z_POWER / Z;

export interface Interval {
	readonly lower: number;
	readonly upper: number;
}

/** A sum of run scores from 0 to 1, which counts as fractional passes. */
export interface Pooled {
	readonly successes: number;
	readonly runs: number;
}

/** The counted runs of one condition of one case. */
export interface Tally {
	readonly runs: number;
	/** The sum of the scores, as fractional passes. */
	readonly total: number;
}

/** The scores of the counted runs of one side of several cases, as fractional passes. */
export function pooledOf<Case>(cases: Iterable<Case>, sideOf: (entry: Case) => Tally) {
	const successes = new Adder();
	let runs = 0;
	for (const entry of cases) {
		const { total, runs: counted } = sideOf(entry);
		successes.add(total);
		runs += counted;
	}

	return { successes: successes.valueOf(), runs } satisfies Pooled;
}

/**
 * The Newcombe hybrid score interval of `plugin` minus `baseline`. It comes from the Wilson interval
 * of each condition. A run score is in [0, 1]. Its variance is thus at most mu(1 - mu) for the mean
 * mu. This motivates the approximation for fractional passes.
 */
export function newcombe(plugin: Pooled, baseline: Pooled) {
	const p = plugin.successes / plugin.runs;
	const q = baseline.successes / baseline.runs;
	const { lower: pluginLower, upper: pluginUpper } = wilson(plugin);
	const { lower: baselineLower, upper: baselineUpper } = wilson(baseline);
	const difference = p - q;

	return {
		lower: difference - Math.hypot(p - pluginLower, baselineUpper - q),
		upper: difference + Math.hypot(pluginUpper - p, q - baselineLower),
	} satisfies Interval;
}

/**
 * The Wilson score interval of a pass rate. It stays inside 0 and 1 and keeps its width at 0% and
 * 100%, where the normal approximation collapses to a point. `runs` must be positive.
 */
export function wilson({ successes, runs }: Pooled) {
	const rate = successes / runs;
	const shrink = 1 + Z ** 2 / runs;
	const center = (rate + Z ** 2 / (2 * runs)) / shrink;
	const half = (Z / shrink) * Math.sqrt((rate * (1 - rate)) / runs + Z ** 2 / (4 * runs ** 2));
	return {
		lower: Math.max(0, center - half),
		upper: Math.min(1, center + half),
	} satisfies Interval;
}

export type PairedSample = ReturnType<typeof paired>;

/** The paired t-interval of the mean difference over the cases; one case has no spread to measure. */
export function paired(center: number, differences: readonly number[]) {
	// The sample variance needs two values. It is thus absent for one case.
	const spread = variance(differences);
	if (typeof spread === 'undefined') return;

	const critical = criticalValue(differences.length);
	const half = critical * Math.sqrt(spread / differences.length);
	return { spread, critical, interval: { lower: center - half, upper: center + half } };
}

// The simulator repeatedly uses the same small Case counts. Bound storage for long-lived callers.
const criticalValues = new Map<number, number>();

function criticalValue(cases: number) {
	return cases > 128
		? tQuantile(UPPER, cases - 1)
		: criticalValues.getOrInsertComputed(cases, count => tQuantile(UPPER, count - 1));
}

/** Span both intervals. One Case has no paired interval. */
export function unionOf(pooled: Interval, other?: Interval) {
	return typeof other === 'undefined'
		? pooled
		: ({
				lower: Math.min(pooled.lower, other.lower),
				upper: Math.max(pooled.upper, other.upper),
			} satisfies Interval);
}

/**
 * A normal approximation to the detectable effect at 80% power. Use the longer side of
 * `interval` around `estimate` because the Newcombe interval is asymmetric near 0% and 100%.
 */
export function detectable({ lower, upper }: Interval, estimate: number) {
	return Math.max(estimate - lower, upper - estimate) * DETECTABLE_FACTOR;
}
