import { AscendoError } from '@ascendo/core/adapter';
import type { JsonObject } from 'type-fest';

/** A plugin that `codex plugin add` would not install, so that no session runs without it. */
export class PluginLoadError extends AscendoError {
	override readonly name = 'PluginLoadError';
	readonly plugin: string;

	constructor(plugin: string, problem: string) {
		super(`Codex does not load the plugin ${plugin}. ${problem}`);
		this.plugin = plugin;
	}
}

/** Codex reads no `metadata.pluginRoot`, so it finds only a path from the marketplace. */
export function checkSource(plugin: string, { source }: JsonObject) {
	if (typeof source !== 'string') return;
	const [first, ...rest] = source.split('/');
	if (first === '.' && !rest.includes('..')) return;
	throw new PluginLoadError(
		plugin,
		`Its source ${source} in the marketplace must start with ./ and contain no ../.`,
	);
}

/**
 * The manifest that `codex plugin add` writes for a plugin without one, but without the MCP servers,
 * which the fakes of the suite replace. An entry that only names and places the plugin gives none.
 */
export function manifestOfEntry(plugin: string, entry: JsonObject) {
	const { name: _name, source: _source, policy: _policy, ...metadata } = entry;
	const [field] = Object.keys(metadata);
	if (typeof field !== 'undefined') {
		const { mcpServers: _servers, ...manifest } = metadata;
		return { ...manifest, name: plugin };
	}
	throw new PluginLoadError(
		plugin,
		'It has no manifest, and its marketplace entry has only a name and a source.',
	);
}
