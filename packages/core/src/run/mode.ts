import { CONDITIONS, type Condition } from './condition.ts';
import { FIRST_WAVE } from './score/index.ts';

/** `lite` runs the plugin condition once per case; `full` runs both conditions in waves until each role has a verdict of enough power. */
export type Mode = 'lite' | 'full';

interface ModePlan {
	readonly conditions: readonly Condition[];
	/** The runs of each case in each condition that the first wave plans. */
	readonly firstWave: number;
	/** Whether the planner adds waves after the first. */
	readonly adaptive: boolean;
	/** Whether a complete invocation deletes the cache entries that it did not use. */
	readonly prunes: boolean;
}

/**
 * The runs of `lite` are the first runs of `full`, so that `full` reuses them from the cache. Every
 * entry that `lite` uses is one that `full` uses too, so only `full` knows which entries are stale.
 */
export function planOf(mode: Mode) {
	switch (mode) {
		case 'lite':
			return {
				conditions: ['plugin'],
				firstWave: 1,
				adaptive: false,
				prunes: false,
			} satisfies ModePlan;
		case 'full':
			return {
				conditions: CONDITIONS,
				firstWave: FIRST_WAVE,
				adaptive: true,
				prunes: true,
			} satisfies ModePlan;
	}
}
