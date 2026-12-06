import { link, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';

import { AgentSchema, layOutPlugin, settleAll, type LoadedPlugin } from '@ascendo/core/adapter';
import { z } from 'zod';

import { checkSource, manifestOfEntry } from './entry.ts';
import { skillNameOf } from './skill.ts';

/** The marketplace of every installed plugin, which only names the cache and the config of Codex. */
const MARKETPLACE = 'ascendo';

/** The cache directory of each plugin, which Codex loads whatever version the manifest names. */
const VERSION = 'local';

const Manifest = z.record(z.string(), z.json());

/** A plugin as Codex installed it in `CODEX_HOME` of a session. */
export interface InstalledPlugin {
	readonly name: string;
	readonly skills: readonly InstalledSkill[];
}

/** A skill where Codex reads it, below `plugins/cache/` of `CODEX_HOME`. */
export interface InstalledSkill {
	/** The name by which Codex lists the skill (see `skillNameOf`). */
	readonly name: string;
	/** The directory of its `SKILL.md`. */
	readonly directory: string;
}

/**
 * Installs each plugin as `codex plugin add` would, at `plugins/cache/<marketplace>/<plugin>/local/`.
 * Codex loads a plugin only from its cache, which is below `CODEX_HOME`, and it loads no plugin whose
 * cache directory is a link. The cache therefore holds real directories with a hard link to each
 * read-only file. Both are in the directory of the invocation, on one volume.
 */
export async function installPlugins(codexHome: string, plugins: readonly LoadedPlugin[]) {
	const cache = join(codexHome, 'plugins', 'cache', MARKETPLACE);
	const installed = await settleAll(
		plugins.map(async plugin => {
			const directory = join(cache, plugin.name, VERSION);
			await installWithoutServers(plugin, directory);

			return {
				name: plugin.name,
				skills: await skillsIn(plugin, directory),
			} satisfies InstalledPlugin;
		}),
	);

	const config = {
		plugins: Object.fromEntries(
			plugins.map(({ name }) => [`${name}@${MARKETPLACE}`, { enabled: true }]),
		),
	};
	return { installed, config };
}

/** A manifest can list a skill at any path, so each directory with a `SKILL.md` is one. */
async function skillsIn({ root, files }: LoadedPlugin, directory: string) {
	return await Promise.all(
		files
			.filter(file => file.endsWith('/SKILL.md'))
			.map(async file => {
				const path = posix.dirname(file);
				const text = await readFile(join(root, file), 'utf8');
				return {
					name: skillNameOf(text, posix.basename(path)),
					directory: join(directory, path),
				} satisfies InstalledSkill;
			}),
	);
}

/**
 * The fakes of the suite replace the MCP servers of the plugin, so the install has no MCP file and no
 * manifest names a server. Codex therefore starts no server of a plugin. `strictMcpConfig` has the
 * same effect in Claude Code.
 */
async function installWithoutServers(plugin: LoadedPlugin, target: string) {
	const manifest = await entryManifestOf(plugin);

	const files = plugin.files.filter(file => !isMcpFile(file));
	await layOutPlugin({ ...plugin, files }, target, async ({ file, from, to }) => {
		if (isManifest(file)) {
			await copyWithoutServers(from, to);
			return;
		}
		await link(from, to);
	});
	if (typeof manifest === 'undefined') return;

	const directory = join(target, '.codex-plugin');
	await mkdir(directory, { recursive: true });
	await writeFile(join(directory, 'plugin.json'), JSON.stringify(manifest), { mode: 0o444 });
}

/** The manifest that Codex takes from the marketplace; absent when the plugin has its own or no marketplace lists it. */
async function entryManifestOf(plugin: LoadedPlugin) {
	const { listing } = plugin;
	if (typeof listing === 'undefined') return;

	const { name } = plugin;
	checkSource(name, listing.entry);
	if (!(await hasManifest(plugin))) return manifestOfEntry(name, listing.entry);
}

/** A root `plugin.json` is a manifest only of an Agent Plugin. */
async function hasManifest({ root, files }: LoadedPlugin) {
	if (files.some(file => isManifest(file) && file !== 'plugin.json')) return true;
	if (!files.includes('plugin.json')) return false;

	const text = await readFile(join(root, 'plugin.json'), 'utf8');
	const { success } = AgentSchema.safeParse(JSON.parse(text));
	return success;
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

/** A new file, as a hard link would pass the change on to the plugin of every other session. */
async function copyWithoutServers(manifest: string, copy: string) {
	const text = await readFile(manifest, 'utf8');
	const { mcpServers: _, ...rest } = Manifest.parse(JSON.parse(text));
	await writeFile(copy, JSON.stringify(rest), { mode: 0o444 });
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
