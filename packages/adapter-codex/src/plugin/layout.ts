import { z } from 'zod';

/** The marketplace of every installed plugin, which only names the cache and the config of Codex. */
export const MARKETPLACE = 'ascendo';

/** The cache directory of each plugin, which Codex loads whatever version the manifest names. */
export const VERSION = 'local';

/** The directories below `CODEX_HOME` that hold the install of every plugin, one directory per plugin. */
export const CACHE = ['plugins', 'cache', MARKETPLACE] as const;

/** A manifest of the plugin that Codex reads. */
export const Manifest = z.record(z.string(), z.json());

/** Whether `file` is a manifest of the plugin that Codex reads. */
export function isManifest(file: string) {
	switch (file) {
		case 'plugin.json':
		case '.codex-plugin/plugin.json':
		case '.claude-plugin/plugin.json':
		case '.cursor-plugin/plugin.json':
			return true;
		default:
			return false;
	}
}
