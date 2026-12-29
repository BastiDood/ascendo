import type { Mode } from '@ascendo/reporter';

/** The first Attempt at which `full` can decide a Role. */
export const FULL_MIN_RUNS = 3;

/** Every Attempt of `lite` fits in the initial sample of `full`. */
export const LITE_RUNS = FULL_MIN_RUNS;

/** The most Attempts of each Case in each Condition that `full` runs unless `+config.ts` sets `maxRuns`. */
export const DEFAULT_MAX_RUNS = 5;

/** The first eligible Verdict and the last Attempt of each Role. */
export interface AttemptLimits {
	readonly minRuns: number;
	readonly maxRuns: number;
}

export function limitsOf(mode: Mode, configured: number): AttemptLimits {
	switch (mode) {
		case 'lite':
			return { minRuns: 1, maxRuns: LITE_RUNS };
		case 'full':
			return { minRuns: FULL_MIN_RUNS, maxRuns: configured };
	}
}
