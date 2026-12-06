import { link, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';

import {
	AgentSchema,
	layOutPlugin,
	settleAll,
	type AgentPlugin,
	type Invoked,
	type LoadedPlugin,
	type UnitId,
} from '@ascendo/core/adapter';
import { z } from 'zod';

import { CACHE, isManifest, Manifest, MARKETPLACE, VERSION } from '#plugin/layout.ts';

import { checkSource, manifestOfEntry } from './entry.ts';

/** A skill of a plugin as a session that runs it reports it. */
export interface PluginSkill extends Invoked {
	readonly plugin: string;
	/** The name by which Codex lists the skill. It omits the name of the plugin. */
	readonly name: string;
	readonly unit: UnitId;
}

/** A skill where Codex reads it, below `plugins/cache/` of `CODEX_HOME`. */
export interface InstalledSkill {
	/** The directory of its `SKILL.md`. */
	readonly directory: string;
	readonly skill: PluginSkill;
}

/**
 * Installs each plugin as `codex plugin add` would, at `plugins/cache/<marketplace>/<plugin>/local/`.
 * Codex loads a plugin only from its cache, which is below `CODEX_HOME`, and it loads no plugin whose
 * cache directory is a link. The cache therefore holds real directories with a hard link to each
 * read-only file. Both are in the directory of the invocation, on one volume.
 */
export async function installPlugins(codexHome: string, plugins: readonly AgentPlugin[]) {
	const cache = join(codexHome, ...CACHE);
	const skills = await settleAll(
		plugins.map(async plugin => {
			const directory = join(cache, plugin.name, VERSION);
			await installWithoutServers(plugin, directory);
			return skillsIn(plugin, directory);
		}),
	);

	const config = {
		plugins: Object.fromEntries(
			plugins.map(({ name }) => [`${name}@${MARKETPLACE}`, { enabled: true }]),
		),
	};
	return { skills: skills.flat(), config };
}

/**
 * Each skill that the model of the plugin names. Each has the name by which Codex lists it, the
 * directory of its `SKILL.md` in the install, and its unit.
 */
export function skillsIn(
	{ name: plugin, model }: Pick<AgentPlugin, 'name' | 'model'>,
	directory: string,
) {
	return model.units.flatMap(({ anchor, names }) =>
		names.map(
			name =>
				({
					directory: join(directory, posix.dirname(anchor)),
					skill: {
						kind: 'skill',
						plugin,
						name: name.slice(plugin.length + 1),
						unit: `${plugin}:${anchor}`,
					},
				}) satisfies InstalledSkill,
		),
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
	try {
		AgentSchema.parse(JSON.parse(text));
		return true;
	} catch (error) {
		if (error instanceof z.ZodError) return false;
		throw error;
	}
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
