/** The 0.975 quantile of the standard normal distribution, for two-sided 95% intervals. */
const Z = 1.959963984540054;

/** The 0.8 quantile of the standard normal distribution, for 80% power. */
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

/**
 * The Newcombe hybrid score interval of `plugin` minus `baseline`, from the Wilson interval of each
 * arm. A run score is in [0, 1], so its variance is at most μ(1 − μ), and the interval of fractional
 * passes is conservative.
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
	const { length: cases } = differences;
	if (cases < 2) return;

	const mean = meanOf(differences);
	const variance = sumOf(differences.map(value => (value - mean) ** 2)) / (cases - 1);
	const half = tQuantile(0.975, cases - 1) * Math.sqrt(variance / cases);
	return { lower: mean - half, upper: mean + half } satisfies Interval;
}

/** `values` must not be empty. */
export function meanOf(values: readonly number[]) {
	return sumOf(values) / values.length;
}

export function sumOf(values: readonly number[]) {
	return values.reduce((total, value) => total + value, 0);
}

/**
 * The smallest mean difference that a test at the width of `interval` around `estimate` detects
 * with 80% power. The half-width is the 0.975 quantile times the standard error, and the power adds
 * the 0.8 quantile. The longer side stands for the half-width, since the Newcombe interval is
 * asymmetric near 0% and 100%. The ratio of the two quantiles grows with the degrees of freedom up
 * to the normal ratio, so the normal ratio never understates the effect.
 */
export function detectable({ lower, upper }: Interval, estimate: number) {
	return Math.max(estimate - lower, upper - estimate) * (1 + Z_POWER / Z);
}

/** The quantile of Student's t distribution for a probability above 0.5, by bisection on its CDF. */
export function tQuantile(probability: number, freedom: number) {
	const target = 2 * probability - 1;
	let low = 0;
	let high = 1;
	while (twoSided(high, freedom) < target) high *= 2;

	for (let step = 0; step < 100; ++step) {
		const middle = (low + high) / 2;
		if (twoSided(middle, freedom) < target) low = middle;
		else high = middle;
	}
	return (low + high) / 2;
}

/**
 * P(|T| ≤ t) for an integer number of degrees of freedom, in the closed form of Abramowitz and
 * Stegun 26.7.3 (odd) and 26.7.4 (even).
 */
function twoSided(t: number, freedom: number) {
	const theta = Math.atan(t / Math.sqrt(freedom));
	const sine = Math.sin(theta);
	const cosine = Math.cos(theta);
	const squared = cosine ** 2;

	if (freedom % 2 === 0) {
		let term = 1;
		let sum = 1;
		for (let k = 1; k <= (freedom - 2) / 2; ++k) {
			term *= (squared * (2 * k - 1)) / (2 * k);
			sum += term;
		}
		return sine * sum;
	}

	if (freedom === 1) return (2 / Math.PI) * theta;

	let term = 1;
	let sum = 1;
	for (let k = 1; k <= (freedom - 3) / 2; ++k) {
		term *= (squared * 2 * k) / (2 * k + 1);
		sum += term;
	}
	return (2 / Math.PI) * (theta + sine * cosine * sum);
}
