import { cp, link, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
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
	/** The path that Codex reads, below `plugins/cache/` of `CODEX_HOME`. */
	readonly directory: string;
}

/**
 * One copy of each plugin for the invocation, without its MCP servers. The fakes of the suite
 * replace them, so the copy has no MCP file and no manifest names a server. Codex therefore starts no
 * server of a plugin. `skipMcpDiscovery` has the same effect in Claude Code.
 */
export class PluginCopies {
	readonly #directory: string;
	/** The copy of each plugin by name, which the first session that loads it makes. */
	readonly #copies = new Map<string, Promise<string>>();

	/** `directory` holds a copy of each plugin, by name. */
	constructor(directory: string) {
		this.#directory = directory;
	}

	/**
	 * Installs each plugin as `codex plugin add` would, at `plugins/cache/<marketplace>/<plugin>/local/`.
	 * Codex loads a plugin only from its cache, which is below `CODEX_HOME`, and it loads no plugin
	 * whose cache directory is a link. The cache therefore holds real directories whose files are
	 * hard links to the copy of the invocation, so that a session writes no file content. Both are in
	 * the directory of the invocation, on one volume. The marketplace lists the copies too, so that a
	 * refresh of the cache by Codex installs no MCP server.
	 */
	async install(codexHome: string, plugins: readonly PluginRoot[]) {
		const marketplace = join(codexHome, 'ascendo-marketplace');
		const installed = await Promise.all(
			plugins.map(async plugin => {
				const copy = await this.#copyOf(plugin);
				const directory = join(
					codexHome,
					'plugins',
					'cache',
					MARKETPLACE,
					plugin.name,
					VERSION,
				);
				await linkTree(copy, directory);
				return { name: plugin.name, copy, directory };
			}),
		);

		await mkdir(join(marketplace, '.claude-plugin'), { recursive: true });
		await writeFile(
			join(marketplace, '.claude-plugin', 'marketplace.json'),
			JSON.stringify({
				name: MARKETPLACE,
				owner: { name: MARKETPLACE },
				plugins: installed.map(({ name, copy }) => ({ name, source: copy })),
			}),
		);

		const config = {
			marketplaces: { [MARKETPLACE]: { source_type: 'local', source: marketplace } },
			plugins: Object.fromEntries(
				plugins.map(({ name }) => [`${name}@${MARKETPLACE}`, { enabled: true }]),
			),
		};
		return {
			installed: installed.map(
				({ name, directory }) => ({ name, directory }) satisfies InstalledPlugin,
			),
			config,
		};
	}

	async #copyOf({ name, root }: PluginRoot) {
		const known = this.#copies.get(name);
		if (typeof known !== 'undefined') return await known;

		const made = strippedCopy(root, join(this.#directory, name));
		this.#copies.set(name, made);
		return await made;
	}
}

/** The directories of `source` again below `target`, with a hard link for each file. */
async function linkTree(source: string, target: string) {
	const entries = await readdir(source, { recursive: true, withFileTypes: true });
	const directories = entries.filter(entry => entry.isDirectory());
	const files = entries.filter(entry => entry.isFile());
	await mkdir(target, { recursive: true });
	await Promise.all(
		directories.map(async ({ parentPath, name }) => {
			await mkdir(join(target, relative(source, parentPath), name), { recursive: true });
		}),
	);
	await Promise.all(
		files.map(async ({ parentPath, name }) => {
			const path = join(relative(source, parentPath), name);
			await link(join(source, path), join(target, path));
		}),
	);
}

/** The plugin without its MCP files, its Git directory, and the `mcpServers` of each manifest. */
async function strippedCopy(root: string, copy: string) {
	await cp(root, copy, { recursive: true, filter: source => isCopied(relative(root, source)) });
	await Promise.all(MANIFESTS.map(async path => await withoutServers(join(copy, path))));
	return copy;
}

/** Codex finds MCP servers in `.mcp.json` and `mcp.json`. No session reads `.git`. */
function isCopied(path: string) {
	switch (path) {
		case '.mcp.json':
		case 'mcp.json':
		case '.git':
			return false;
		default:
			return true;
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
