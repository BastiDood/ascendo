import type { Mode } from '@ascendo/reporter';

/** The most Attempts of each Case in each Condition that `lite` runs. */
export const LITE_RUNS = 3;

/** The most Attempts of each Case in each Condition that `full` runs unless `+config.ts` sets `maxRuns`. */
export const DEFAULT_MAX_RUNS = 5;

/**
 * The most Attempts of each Case in each Condition. The Modes differ in nothing else. A later `full`
 * thus reuses the Attempts of `lite`.
 */
export function maxRunsOf(mode: Mode, configured: number) {
	switch (mode) {
		case 'lite':
			return Math.min(LITE_RUNS, configured);
		case 'full':
			return configured;
	}
}
