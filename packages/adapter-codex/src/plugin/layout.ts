import { isAgentManifest } from '@ascendo/adapter/plugin';
import type { UnknownRecord } from 'type-fest';

/** The marketplace of every installed plugin, which only names the cache and the config of Codex. */
export const MARKETPLACE = 'ascendo';

/** The cache directory of each plugin, which Codex loads whatever version the manifest names. */
export const VERSION = 'local';

/** The directories below `CODEX_HOME` that hold the install of every plugin, one directory per plugin. */
export const CACHE = ['plugins', 'cache', MARKETPLACE] as const;

/** The root manifest, which Codex reads first when it is the manifest of an Agent Plugin. */
export const AGENT_MANIFEST = 'plugin.json';

/** The other manifests that Codex looks for in this order. */
const MANIFESTS = [
	'.codex-plugin/plugin.json',
	'.claude-plugin/plugin.json',
	'.cursor-plugin/plugin.json',
];

/** Whether `file` is a manifest of the plugin that Codex reads. */
export function isManifest(file: string) {
	return file === AGENT_MANIFEST || MANIFESTS.includes(file);
}

/** The manifest that Codex reads among the parsed manifests of a plugin by path; none without one. */
export function codexManifestOf(manifests: ReadonlyMap<string, UnknownRecord>) {
	const root = manifests.get(AGENT_MANIFEST);
	if (typeof root !== 'undefined' && isAgentManifest(root)) {
		return { path: AGENT_MANIFEST, manifest: root };
	}
	for (const path of MANIFESTS) {
		const manifest = manifests.get(path);
		if (typeof manifest !== 'undefined') return { path, manifest };
	}
}

/**
 * Files at or below these paths Codex reads on its own into every session. The manifests and the
 * skills are not among them. The overlay and the migrated commands are in `.codex-plugin/`. Codex reads `hooks/` only
 * for a plugin whose manifest has no `hooks`. The paths match in any letter case.
 */
export const LOADED_PATHS = ['.codex-plugin', 'hooks', '.mcp.json', 'mcp.json', '.app.json'];
