import { link, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { layOutPlugin, parseManifest } from '@ascendo/adapter/plugin';
import { settleAll } from '@ascendo/adapter/settle';
import type { AgentPlugin, Invoked, LoadedPlugin, ExcerptId } from '@ascendo/core/harness';

import { CACHE, codexManifestOf, isManifest, MARKETPLACE, VERSION } from '#plugin/layout.ts';

import { checkSource, manifestOfEntry } from './entry.ts';

/** A skill of a plugin as a session that runs it reports it. */
export interface PluginSkill extends Invoked {
	readonly plugin: string;
	/** The name by which Codex lists the skill. It omits the name of the plugin. */
	readonly name: string;
	readonly excerpt: ExcerptId;
}

/** A skill that Codex reads below `plugins/cache/` of `CODEX_HOME`. */
export interface InstalledSkill {
	/** The directory of its `SKILL.md`. */
	readonly directory: string;
	readonly skill: PluginSkill;
}

/**
 * The manifests that each install of an invocation writes for each plugin. The plugins of an invocation
 * are the same objects in every session. Each plugin therefore reads its manifests once.
 */
interface Manifests {
	readonly stripped: ReadonlyMap<string, string>;
	readonly entry?: string;
}

export class InstallManifests extends Memo<LoadedPlugin, Promise<Manifests>> {
	constructor() {
		super(manifestsOf);
	}
}

/**
 * The text of each manifest of the plugin without its MCP servers is keyed by file. The text of the
 * manifest that Codex takes from the marketplace is given separately.
 */
async function manifestsOf({ name, root, files, listing }: LoadedPlugin) {
	if (typeof listing !== 'undefined') checkSource(name, listing.entry);

	const parsed = new Map(
		await settleAll(
			files
				.filter(file => isManifest(file))
				.map(async file => {
					const bytes = await readFile(join(root, file));
					return [file, parseManifest(name, file, bytes)] as const;
				}),
		),
	);
	const stripped = new Map(
		parsed.entries().map(([file, { mcpServers: _, ...rest }]) => [file, JSON.stringify(rest)]),
	);
	return typeof listing === 'undefined' || typeof codexManifestOf(parsed) !== 'undefined'
		? { stripped }
		: { stripped, entry: JSON.stringify(manifestOfEntry(name, listing.entry)) };
}

/** The skills of an install and the config that loads it. */
export type Install = Awaited<ReturnType<typeof installPlugins>>;

/**
 * Installs each plugin into `plugins/cache/<marketplace>/<plugin>/local/` without `codex plugin add`.
 * Codex loads a plugin only from its cache. The cache is below `CODEX_HOME`. Codex loads no plugin whose
 * cache directory is a link. The cache therefore holds real directories with a hard link to each
 * read-only file. Both are in the directory of the invocation and on one volume.
 */
export async function installPlugins(
	manifests: InstallManifests,
	codexHome: string,
	plugins: readonly AgentPlugin[],
) {
	const cache = join(codexHome, ...CACHE);
	const skills = await settleAll(
		plugins.map(async plugin => {
			const directory = join(cache, plugin.name, VERSION);
			await installWithoutServers(manifests, plugin, directory);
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
 * The fakes of the suite replace the MCP servers of the plugin. The install therefore has no MCP file.
 * No manifest names a server. Codex starts no server of a plugin. `strictMcpConfig` has the same
 * effect in Claude Code.
 */
async function installWithoutServers(
	manifests: InstallManifests,
	plugin: LoadedPlugin,
	target: string,
) {
	const { stripped, entry } = await manifests.get(plugin);
	const files = plugin.files.filter(file => !isMcpFile(file));
	await layOutPlugin({ ...plugin, files }, target, async ({ file, from, to }) => {
		// A new file. A hard link would pass the change on to the plugin of every other session.
		const manifest = stripped.get(file);
		if (typeof manifest !== 'undefined') {
			await writeFile(to, manifest, { mode: 0o444 });
			return;
		}
		await link(from, to);
	});
	if (typeof entry === 'undefined') return;

	const directory = join(target, '.codex-plugin');
	await mkdir(directory, { recursive: true });
	await writeFile(join(directory, 'plugin.json'), entry, { mode: 0o444 });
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

/**
 * Each skill that the scope of the plugin names. Each has the name by which Codex lists it, the
 * directory of its `SKILL.md` in the install, and its excerpt.
 */
export function skillsIn(
	{ name: plugin, scope }: Pick<AgentPlugin, 'name' | 'scope'>,
	directory: string,
) {
	const skills: InstalledSkill[] = [];
	for (const { path, part, activation } of scope.excerpts) {
		const names = activation?.names;
		if (typeof names === 'undefined') continue;
		for (const name of names) {
			skills.push({
				directory: join(directory, posix.dirname(path)),
				skill: {
					kind: 'skill',
					plugin,
					name,
					excerpt: `${plugin}:${part}:${path}`,
				},
			});
		}
	}
	return skills;
}
