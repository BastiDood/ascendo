import type { RunSettings } from '#contract/config.ts';

import type { ConfigExport } from './discover/index.ts';

export interface Settings {
	readonly runs: number;
	readonly ablation: boolean;
	readonly concurrency: number;
	readonly run: RunSettings;
	readonly mock: RunSettings;
	readonly judge: RunSettings;
}

export function resolveSettings({
	models: { run, mock, judge },
	runs,
	ablation,
	concurrency,
}: ConfigExport) {
	return {
		runs,
		ablation,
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
