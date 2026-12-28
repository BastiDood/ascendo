import type { AdapterSettings } from '@ascendo/core';
import type { Harness } from '@ascendo/core/harness';
import type { HarnessSettings, Settings } from '@ascendo/reporter';

export type { HarnessSettings, Settings };

/** The section of each Harness that the file declares one for. */
export type Overrides = ReadonlyMap<string, AdapterSettings>;

export function resolveSettings(
	harness: Harness,
	{ concurrency, votes, maxRuns }: Pick<Settings, 'concurrency' | 'votes' | 'maxRuns'>,
) {
	const judge = harness.judge ?? harness;
	const { voting } = judge;
	let { settings } = judge;
	if (typeof voting !== 'undefined') {
		settings = typeof harness.judge === 'undefined' ? voting.defaults : voting.settings;
	}

	return {
		concurrency,
		votes,
		maxRuns,
		run: { harness: harness.id, runtime: harness.runtime, settings: harness.settings },
		judge: { harness: judge.id, runtime: judge.runtime, settings },
	} satisfies Settings;
}

/** The settings of the sessions that answer a message with `overrides`. */
export function settingsOf(run: HarnessSettings, overrides: Overrides) {
	const section = overrides.get(run.harness);
	return typeof section === 'undefined'
		? run
		: ({ ...run, settings: { ...run.settings, ...section } } satisfies HarnessSettings);
}
