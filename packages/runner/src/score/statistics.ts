import type { Interval } from '@ascendo/reporter';

// Evaluate sqrt(2) * erfinv(0.95) at exactly 0.95 before rounding to binary64.
const Z = 1.9599639845400543;

/** A sum of Run scores from 0 to 1, which counts as fractional passes. */
interface Pooled {
	readonly successes: number;
	readonly runs: number;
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
