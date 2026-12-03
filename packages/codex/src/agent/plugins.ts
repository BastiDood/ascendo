import { link, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { layOutPlugin, settleAll, type LoadedPlugin } from '@ascendo/core/adapter';
import { z } from 'zod';

/** The marketplace that Ascendo writes into each session, which names the plugins under test. */
const MARKETPLACE = 'ascendo';

/** The cache directory of each plugin, which Codex loads whatever version the manifest names. */
const VERSION = 'local';

const Manifest = z.record(z.string(), z.json());

/** A plugin as Codex installed it in the home of a session. */
export interface InstalledPlugin {
	readonly name: string;
	/** The path that Codex reads, below `plugins/cache/` of `CODEX_HOME`. */
	readonly directory: string;
}

/**
 * Installs each plugin as `codex plugin add` would, at `plugins/cache/<marketplace>/<plugin>/local/`.
 * Codex loads a plugin only from its cache, which is below `CODEX_HOME`, and it loads no plugin whose
 * cache directory is a link. The cache therefore holds real directories with a hard link to each
 * read-only file. Both are in the directory of the invocation, on one volume. The marketplace lists
 * a second layout, so that a refresh of the cache by Codex installs no MCP server either.
 */
export async function installPlugins(codexHome: string, plugins: readonly LoadedPlugin[]) {
	const marketplace = join(codexHome, 'ascendo-marketplace');
	const cache = join(codexHome, 'plugins', 'cache', MARKETPLACE);
	const laidOut = await settleAll(
		plugins.map(async plugin => {
			const { name } = plugin;
			const source = join(marketplace, 'plugins', name);
			const directory = join(cache, name, VERSION);
			await settleAll([
				layOutWithoutServers(plugin, source),
				layOutWithoutServers(plugin, directory),
			]);
			return { source, installed: { name, directory } satisfies InstalledPlugin };
		}),
	);

	await mkdir(join(marketplace, '.claude-plugin'), { recursive: true });
	await writeFile(
		join(marketplace, '.claude-plugin', 'marketplace.json'),
		JSON.stringify({
			name: MARKETPLACE,
			owner: { name: MARKETPLACE },
			plugins: laidOut.map(({ source, installed: { name } }) => ({ name, source })),
		}),
	);

	const config = {
		marketplaces: { [MARKETPLACE]: { source_type: 'local', source: marketplace } },
		plugins: Object.fromEntries(
			plugins.map(({ name }) => [`${name}@${MARKETPLACE}`, { enabled: true }]),
		),
	};
	return { installed: laidOut.map(({ installed }) => installed), config };
}

/**
 * The fakes of the suite replace the MCP servers of the plugin, so the layout has no MCP file and no
 * manifest names a server. Codex therefore starts no server of a plugin. `skipMcpDiscovery` has the
 * same effect in Claude Code.
 */
async function layOutWithoutServers(plugin: LoadedPlugin, target: string) {
	const files = plugin.files.filter(file => !isMcpFile(file));
	await layOutPlugin({ ...plugin, files }, target, async ({ file, from, to }) => {
		await (isManifest(file) ? copyWithoutServers(from, to) : link(from, to));
	});
}

/** Whether Codex finds MCP servers in `file` of the plugin. */
function isMcpFile(file: string) {
	switch (file) {
		case '.mcp.json':
		case 'mcp.json':
			return true;
		default:
			return false;
	}
}

/** Whether `file` is a manifest of the plugin that Codex reads. */
function isManifest(file: string) {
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

/** A new file, as a hard link would pass the change on to the plugin of every other session. */
async function copyWithoutServers(manifest: string, copy: string) {
	const text = await readFile(manifest, 'utf8');
	const { mcpServers: _, ...rest } = Manifest.parse(JSON.parse(text));
	await writeFile(copy, JSON.stringify(rest), { mode: 0o444 });
}
