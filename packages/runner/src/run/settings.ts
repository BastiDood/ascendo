import { Memo } from '@ascendo/adapter/memo';
import type { AdapterSettings } from '@ascendo/core';
import type { Harness } from '@ascendo/core/harness';
import type { HarnessSettings, Settings } from '@ascendo/reporter';

export type { HarnessSettings, Settings } from '@ascendo/reporter';

/** All omitted sections share the same settings lookup. */
export const NO_OVERRIDES: AdapterSettings = {};

/** Discovery supplies one section for each applicable Harness. */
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

/** Both Conditions and every Attempt share a Case or Turn's resolved settings. */
export class AgentSettings {
	readonly #id;
	readonly #bySection;

	constructor(run: HarnessSettings) {
		const { harness, runtime, settings } = run;
		this.#id = harness;
		this.#bySection = new Memo((section: AdapterSettings) =>
			section === NO_OVERRIDES
				? run
				: { harness, runtime, settings: { ...settings, ...section } },
		);
	}

	get(overrides: Overrides) {
		const section = ownOverrides(overrides, this.#id);
		return this.#bySection.get(section);
	}
}

export function ownOverrides(overrides: Overrides, harness: string) {
	const section = overrides.get(harness);
	if (typeof section === 'undefined') {
		throw new TypeError(`Discovery resolved no overrides for \`${harness}\`.`);
	}
	return section;
}
