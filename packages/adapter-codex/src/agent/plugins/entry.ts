import { AscendoError } from '@ascendo/core';
import type { MarketplaceEntry } from '@ascendo/core/harness';

/** A plugin that Codex would not load. The install refuses it so that no session runs without it. */
export class PluginLoadError extends AscendoError {
	override readonly name = 'PluginLoadError';
	readonly plugin: string;

	constructor(plugin: string, problem: string) {
		super(`Codex does not load the plugin \`${plugin}\`. ${problem}`);
		this.plugin = plugin;
	}
}

/** Codex reads no `metadata.pluginRoot`. It therefore finds only a path from the marketplace. */
export function checkSource(plugin: string, { source }: Pick<MarketplaceEntry, 'source'>) {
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
export function manifestOfEntry(
	plugin: string,
	{ name: _name, source: _source, policy: _policy, ...metadata }: MarketplaceEntry,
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
