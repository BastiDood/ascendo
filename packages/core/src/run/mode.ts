import type { Condition } from './condition.ts';

/** `lite` runs the plugin condition once per case; `full` runs both conditions often enough for a verdict. */
export type Mode = 'lite' | 'full';

interface ModePlan {
	readonly conditions: readonly Condition[];
	readonly runs: number;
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
			return { conditions: ['plugin'], runs: 1, prunes: false } satisfies ModePlan;
		case 'full':
			return { conditions: ['baseline', 'plugin'], runs: 3, prunes: true } satisfies ModePlan;
	}
}
