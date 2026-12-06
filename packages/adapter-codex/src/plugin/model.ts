import type { PluginModel } from '@ascendo/core/adapter';

/** How Codex consumes a plugin: every part is surface. */
export function model() {
	return { units: [], executes: false, roots: [] } satisfies PluginModel;
}
