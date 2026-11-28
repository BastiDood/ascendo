import type { RunSettings } from '#contract/config.ts';

import type { ConfigExport } from './discover/index.ts';

export interface Settings {
	readonly concurrency: number;
	readonly run: RunSettings;
	readonly mock: RunSettings;
	readonly judge: RunSettings;
}

export function resolveSettings({ models: { run, mock, judge }, concurrency }: ConfigExport) {
	return {
		concurrency,
		run,
		mock: { ...run, ...mock },
		judge: { ...run, ...judge },
	} satisfies Settings;
}

/** The model settings as a JSON value, for the keys of the cache. */
export function settingsValue({ model, effort, thinking }: RunSettings) {
	return { model, effort: effort ?? null, thinking: thinking ?? null };
}
