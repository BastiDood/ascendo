import type { JsonObject } from 'type-fest';

import type { Harness } from '#adapter/harness.ts';
import type { Config } from '#contract/config.ts';

/**
 * A harness by its ID and the settings that its sessions start from. It is a type, so that the keys
 * can hash it as JSON.
 */
// oxlint-disable-next-line typescript/consistent-type-definitions
export type HarnessSettings = {
	readonly harness: string;
	readonly settings: JsonObject;
};

/** What the report gives of the settings of an invocation. */
export interface Settings {
	readonly concurrency: number;
	/** Default Vote count before individual Judges override it. */
	readonly votes: number;
	/** The harness of the agent sessions and the turn recordings. */
	readonly run: HarnessSettings;
	/** The harness of the judge votes. */
	readonly judge: HarnessSettings;
}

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
export function harnessesOf({ harness }: Pick<Config, 'harness'>) {
	return 'start' in harness ? [harness] : harness;
}

/** A harness without `judge` judges its own runs. */
export function judgeOf(harness: Harness) {
	return harness.judge ?? harness;
}
