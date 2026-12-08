import quantile from '@stdlib/stats-base-dists-t-quantile';
import { Adder, mean, variance } from 'd3-array';

/** The confidence of every interval of the report. */
export const CONFIDENCE = 0.95;

/** The two-sided `CONFIDENCE` quantile of the standard normal distribution. */
const Z = 1.959963984540054;

/** The power at which a verdict reports its detectable effect and at which a role of `full` detects its target. */
export const POWER = 0.8;

/** The `POWER` quantile of the standard normal distribution. */
const Z_POWER = 0.8416212335729143;

export interface Interval {
	readonly lower: number;
	readonly upper: number;
}

/** A sum of run scores from 0 to 1, which counts as fractional passes. */
export interface Pooled {
	readonly successes: number;
	readonly runs: number;
}

/** The completed runs of one condition of one case. */
export interface Tally {
	readonly runs: number;
	/** The sum of the scores, as fractional passes. */
	readonly total: number;
}

/** The scores of the completed runs of one side of several cases, as fractional passes. */
export function pooledOf<Case>(cases: Iterable<Case>, sideOf: (entry: Case) => Tally) {
	const successes = new Adder();
	let runs = 0;
	for (const entry of cases) {
		const { total, runs: completed } = sideOf(entry);
		successes.add(total);
		runs += completed;
	}

	return { successes: successes.valueOf(), runs } satisfies Pooled;
}

/**
 * The Newcombe hybrid score interval of `plugin` minus `baseline`. It comes from the Wilson interval
 * of each condition. A run score is in [0, 1]. Its variance is thus at most mu(1 - mu) for the mean
 * mu. The interval of fractional passes is therefore conservative.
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

/** The paired t-interval of the mean difference over the cases; one case has no spread to measure. */
export function paired(differences: readonly number[]) {
	const center = mean(differences);
	// The sample variance needs two values. It is thus absent for one case.
	const spread = variance(differences);
	if (typeof center === 'undefined' || typeof spread === 'undefined') return;

	const half = pairedHalfWidth(spread, differences.length);
	return { lower: center - half, upper: center + half } satisfies Interval;
}

/** The half-width of the paired t-interval over `cases` differences with the sample variance `spread`. */
export function pairedHalfWidth(spread: number, cases: number) {
	return quantile(1 - (1 - CONFIDENCE) / 2, cases - 1) * Math.sqrt(spread / cases);
}

/**
 * The union of the Newcombe interval over the pooled runs and the paired t-interval over the
 * cases, so that a verdict holds under the sampling of the runs and under the spread between the
 * cases. The paired interval collapses when every difference is equal. One case has none.
 */
export function unionOf(pooled: Interval, spread?: Interval) {
	return typeof spread === 'undefined'
		? pooled
		: ({
				lower: Math.min(pooled.lower, spread.lower),
				upper: Math.max(pooled.upper, spread.upper),
			} satisfies Interval);
}

/**
 * The smallest mean difference that a test at the width of `interval` around `estimate` detects
 * with 80% power. The half-width is the two-sided `CONFIDENCE` quantile times the standard error.
 * The power adds the 0.8 quantile. The longer side stands for the half-width because the Newcombe
 * interval is asymmetric near 0% and 100%. The ratio of the two quantiles grows with the degrees of
 * freedom up to the normal ratio. The normal ratio thus never understates the effect.
 */
export function detectable({ lower, upper }: Interval, estimate: number) {
	return Math.max(estimate - lower, upper - estimate) * (1 + Z_POWER / Z);
}
