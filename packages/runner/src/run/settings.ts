import type { Harness } from '@ascendo/core/harness';
import type { Settings } from '@ascendo/reporter';

export type { HarnessSettings, Settings } from '@ascendo/reporter';

export function resolveSettings(
	harness: Harness,
	{ concurrency, votes }: Pick<Settings, 'concurrency' | 'votes'>,
) {
	const { id, settings, voting } = judgeOf(harness);
	return {
		concurrency,
		votes,
		run: { harness: harness.id, settings: harness.settings },
		judge: { harness: id, settings: voting?.settings ?? settings },
	} satisfies Settings;
}

/** The harnesses of the suite in the order that `+config.ts` lists them. */
/** A harness without `judge` judges its own runs. */
export function judgeOf(harness: Harness) {
	return harness.judge ?? harness;
}
