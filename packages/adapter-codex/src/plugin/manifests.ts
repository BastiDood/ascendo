import { AscendoError } from '@ascendo/core';
import type { UnknownRecord } from 'type-fest';

import { codexManifestOf } from './layout.ts';

/** A plugin that Codex would not load. The install refuses it so that no session runs without it. */
export class PluginLoadError extends AscendoError {
	override readonly name = 'PluginLoadError';
	readonly plugin: string;

	constructor(plugin: string, problem: string) {
		super(`Codex does not load the plugin \`${plugin}\`. ${problem}`);
		this.plugin = plugin;
	}
}

interface ManifestText {
	readonly stripped: ReadonlyMap<string, string>;
	readonly entry?: string;
}

/** Manifest text prepared from the snapshot used to derive the Plugin Scope. */
export class InstallManifests {
	readonly #prepared: ManifestText | PluginLoadError;

	constructor(
		name: string,
		manifests: ReadonlyMap<string, UnknownRecord>,
		entry?: UnknownRecord,
	) {
		try {
			this.#prepared = manifestText(name, manifests, entry);
		} catch (error) {
			if (!(error instanceof PluginLoadError)) throw error;
			// Only a Session that installs the Plugin needs a supported marketplace entry.
			this.#prepared = error;
		}
	}

	get text() {
		if (this.#prepared instanceof PluginLoadError) throw this.#prepared;
		return this.#prepared;
	}
}

function manifestText(
	name: string,
	manifests: ReadonlyMap<string, UnknownRecord>,
	entry?: UnknownRecord,
) {
	if (typeof entry !== 'undefined') checkSource(name, entry);

	const stripped = new Map(
		manifests
			.entries()
			.map(([file, { mcpServers: _, ...rest }]) => [file, JSON.stringify(rest)]),
	);
	return typeof entry === 'undefined' || typeof codexManifestOf(manifests) !== 'undefined'
		? { stripped }
		: { stripped, entry: JSON.stringify(manifestOfEntry(name, entry)) };
}

/** Codex reads no `metadata.pluginRoot`. It therefore finds only a path from the marketplace. */
function checkSource(plugin: string, { source }: UnknownRecord) {
	if (typeof source !== 'string') return;

	const [first, ...rest] = source.split('/');
	if (first === '.' && !rest.includes('..')) return;

	throw new PluginLoadError(
		plugin,
		`Its source \`${source}\` in the marketplace must start with \`./\` and contain no \`../\`.`,
	);
}

/**
 * The manifest that the install writes for a plugin without one. It leaves out the MCP
 * servers, which the fakes of the suite replace. An entry that only names and places the plugin
 * gives none.
 */
function manifestOfEntry(
	plugin: string,
	{ name: _name, source: _source, policy: _policy, ...metadata }: UnknownRecord,
) {
	const { length } = Object.keys(metadata);
	if (length > 0) {
		const { mcpServers: _servers, ...manifest } = metadata;
		return { ...manifest, name: plugin };
	}
	throw new PluginLoadError(
		plugin,
		'It has no manifest. Its marketplace entry has only a name and a source.',
	);
}
