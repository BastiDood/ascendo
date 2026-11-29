import type { RunSettings, Thinking } from '#contract/config.ts';

import type { ConfigExport } from './discover/index.ts';

export interface Settings {
	readonly concurrency: number;
	readonly run: RunSettings;
	readonly judge: RunSettings;
}

export function resolveSettings({
	models: { run, judge },
	concurrency,
}: Pick<ConfigExport, 'models' | 'concurrency'>) {
	return {
		concurrency,
		run,
		judge: { ...run, ...judge },
	} satisfies Settings;
}

/** The model settings as a JSON value, for the keys of the cache. */
export function settingsValue({ model, effort, thinking }: RunSettings) {
	return {
		model,
		effort: effort ?? null,
		thinking: typeof thinking === 'undefined' ? null : thinkingValue(thinking),
	};
}

/** The same keys as the settings, as a JSON object. */
function thinkingValue(thinking: Thinking) {
	switch (thinking.type) {
		case 'adaptive':
		case 'disabled':
			return { type: thinking.type };
		case 'enabled': {
			const { type, budgetTokens } = thinking;
			return typeof budgetTokens === 'undefined' ? { type } : { type, budgetTokens };
		}
	}
}
