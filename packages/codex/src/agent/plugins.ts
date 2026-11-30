import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { PluginRoot } from '@ascendo/core/adapter';
import { z } from 'zod';

/** The marketplace that Ascendo writes into each session, which names the plugins under test. */
const MARKETPLACE = 'ascendo';

/** The cache directory of each plugin, which Codex loads whatever version the manifest names. */
const VERSION = 'local';

/** Every manifest that Codex reads, in its order. */
const MANIFESTS = [
	'plugin.json',
	join('.codex-plugin', 'plugin.json'),
	join('.claude-plugin', 'plugin.json'),
	join('.cursor-plugin', 'plugin.json'),
];

const Manifest = z.record(z.string(), z.json());

/** A plugin as Codex installed it in the home of a session. */
export interface InstalledPlugin {
	readonly name: string;
	/** The copy that Codex reads, below `plugins/cache/` of `CODEX_HOME`. */
	readonly directory: string;
}

/**
 * Installs each plugin as `codex plugin add` would, at `plugins/cache/<marketplace>/<plugin>/local/`,
 * without its MCP servers. The fakes of the suite replace them, so the copy has no MCP file and no
 * manifest names a server. Codex therefore starts no server of a plugin, as `skipMcpDiscovery` keeps
 * Claude Code from starting one.
 */
export async function installPlugins(codexHome: string, plugins: readonly PluginRoot[]) {
	const marketplace = join(codexHome, 'ascendo-marketplace');
	const installed = await Promise.all(
		plugins.map(async ({ name, root }) => {
			const directory = join(codexHome, 'plugins', 'cache', MARKETPLACE, name, VERSION);
			await cp(root, directory, {
				recursive: true,
				filter: source => !isMcpFile(relative(root, source)),
			});
			await Promise.all(
				MANIFESTS.map(async path => await withoutServers(join(directory, path))),
			);
			return { name, directory } satisfies InstalledPlugin;
		}),
	);

	await mkdir(join(marketplace, '.claude-plugin'), { recursive: true });
	await writeFile(
		join(marketplace, '.claude-plugin', 'marketplace.json'),
		JSON.stringify({
			name: MARKETPLACE,
			owner: { name: MARKETPLACE },
			plugins: plugins.map(({ name, root }) => ({ name, source: root })),
		}),
	);

	const config = {
		marketplaces: { [MARKETPLACE]: { source_type: 'local', source: marketplace } },
		plugins: Object.fromEntries(
			plugins.map(({ name }) => [`${name}@${MARKETPLACE}`, { enabled: true }]),
		),
	};
	return { installed, config };
}

/** A file in which Codex finds the MCP servers of a manifest without `mcpServers`. */
function isMcpFile(path: string) {
	switch (path) {
		case '.mcp.json':
		case 'mcp.json':
			return true;
		default:
			return false;
	}
}

/** Removes `mcpServers` from the manifest, which declares the servers inline or names their files. */
async function withoutServers(manifest: string) {
	const text = await readIfExists(manifest);
	if (typeof text === 'undefined') return;

	const { mcpServers: _, ...rest } = Manifest.parse(JSON.parse(text));
	await writeFile(manifest, JSON.stringify(rest));
}

/** Absent when the file is missing, so that a missing manifest is an expected outcome. */
async function readIfExists(file: string) {
	try {
		return await readFile(file, 'utf8');
	} catch (error) {
		if (
			typeof error === 'object' &&
			error !== null &&
			'code' in error &&
			error.code === 'ENOENT'
		) {
			return;
		}
		throw error;
	}
}
