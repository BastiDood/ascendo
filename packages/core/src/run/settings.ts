import type { JsonObject } from 'type-fest';

import type { Harness } from '#adapter/harness.ts';

import type { ConfigExport } from './discover/index.ts';

/** A harness by its ID, with the settings that its sessions start from. A type, so that the keys can hash it as JSON. */
// oxlint-disable-next-line typescript/consistent-type-definitions
export type HarnessSettings = {
	readonly harness: string;
	readonly settings: JsonObject;
};

/** What the report gives of the settings of an invocation. */
export interface Settings {
	readonly concurrency: number;
	/** The harness of the agent sessions and the turn recordings. */
	readonly run: HarnessSettings;
	/** The harness of the judge votes. */
	readonly judge: HarnessSettings;
}

export function resolveSettings({
	harness,
	concurrency,
}: Pick<ConfigExport, 'harness' | 'concurrency'>) {
	return {
		concurrency,
		run: settingsOf(harness),
		judge: settingsOf(judgeOf(harness)),
	} satisfies Settings;
}

function settingsOf({ id, settings }: Harness) {
	return { harness: id, settings } satisfies HarnessSettings;
}

/** A harness without `judge` judges its own runs. */
export function judgeOf(harness: Harness) {
	return harness.judge ?? harness;
}
