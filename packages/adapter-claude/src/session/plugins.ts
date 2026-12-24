import type { SDKSystemMessage, SdkPluginConfig, Settings } from '@anthropic-ai/claude-agent-sdk';
import { AscendoError } from '@ascendo/core';
import type { LoadedPlugin } from '@ascendo/core/harness';

type ObservedPlugins = Pick<SDKSystemMessage, 'plugins' | 'plugin_errors'>;

/** A plugin that a marketplace lists. It carries the fields of its listing. */
interface ListedPlugin extends NonNullable<LoadedPlugin['listing']> {
	readonly name: string;
}

/** Without the plugin, the session would count as a run of the plugin condition. */
export class PluginLoadError extends AscendoError {
	override readonly name = 'PluginLoadError';
	readonly plugin: string;

	constructor(plugin: string, problems: readonly string[]) {
		super([`Claude Code did not load the plugin \`${plugin}\`.`, ...problems].join('\n'));
		this.plugin = plugin;
	}
}

/**
 * The settings that enable the plugins of a marketplace. Claude Code loads each plugin in place with
 * the components of its entry.
 */
export function marketplaceSettings(plugins: readonly LoadedPlugin[]) {
	const listed = plugins.reduce<ListedPlugin[]>((found, { name, listing }) => {
		if (typeof listing === 'object') found.push({ name, ...listing });
		return found;
	}, []);

	return {
		extraKnownMarketplaces: Object.fromEntries(
			listed.map(({ marketplace, root }) => [
				marketplace,
				{ source: { source: 'directory', path: root } },
			]),
		),
		enabledPlugins: Object.fromEntries(
			listed.map(({ name, marketplace }) => [`${name}@${marketplace}`, true]),
		),
	} satisfies Settings;
}

/** The plugins that no marketplace lists. The fakes of the suite replace the MCP servers of each one. */
export function localPlugins(plugins: readonly LoadedPlugin[]) {
	return plugins.reduce<SdkPluginConfig[]>((configs, { root, listing }) => {
		if (typeof listing === 'undefined') {
			configs.push({ type: 'local', path: root, skipMcpDiscovery: true });
		}
		return configs;
	}, []);
}

/** Claude Code skips a plugin that it cannot load. It gives the session no error. */
export function checkLoaded(
	{ plugins: loaded, plugin_errors: errors = [] }: ObservedPlugins,
	plugins: readonly LoadedPlugin[],
) {
	const names = new Set(loaded.values().map(({ name }) => name));
	const missing = plugins.find(({ name }) => !names.has(name));
	if (typeof missing === 'undefined') return;

	throw new PluginLoadError(
		missing.name,
		errors.map(({ plugin, message }) => `\`${plugin}\`: ${message}`),
	);
}
