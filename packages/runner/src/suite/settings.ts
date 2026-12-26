import { Memo } from '@ascendo/adapter/memo';
import type { AdapterSettings } from '@ascendo/core';
import type { Harness } from '@ascendo/core/harness';
import type { HarnessSettings, Settings } from '@ascendo/reporter';

export type { HarnessSettings, Settings };

/** The section of each Harness that the file declares one for. */
export type Overrides = ReadonlyMap<string, AdapterSettings>;

export function resolveSettings(
	harness: Harness,
	{ concurrency, votes }: Pick<Settings, 'concurrency' | 'votes'>,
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
		run: { harness: harness.id, runtime: harness.runtime, settings: harness.settings },
		judge: { harness: judge.id, runtime: judge.runtime, settings },
	} satisfies Settings;
}

/** Both Conditions and every Attempt share the resolved settings of a message. */
export class AgentSettings {
	readonly #id;
	readonly #bySection;

	constructor(run: HarnessSettings) {
		const { harness, runtime, settings } = run;
		this.#id = harness;
		this.#bySection = new Memo((section?: AdapterSettings) =>
			typeof section === 'undefined'
				? run
				: { harness, runtime, settings: { ...settings, ...section } },
		);
	}

	get(overrides: Overrides) {
		return this.#bySection.get(overrides.get(this.#id));
	}
}
