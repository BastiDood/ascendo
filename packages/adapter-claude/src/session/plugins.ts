import type { SDKSystemMessage, SdkPluginConfig, Settings } from '@anthropic-ai/claude-agent-sdk';
import { AscendoError, type LoadedPlugin } from '@ascendo/core/adapter';

type ObservedPlugins = Pick<SDKSystemMessage, 'plugins' | 'plugin_errors'>;

/** Without the plugin, the session would count as a run of the plugin condition. */
export class PluginLoadError extends AscendoError {
	override readonly name = 'PluginLoadError';
	readonly plugin: string;

	constructor(plugin: string, problems: readonly string[]) {
		super([`Claude Code did not load the plugin ${plugin}.`, ...problems].join('\n'));
		this.plugin = plugin;
	}
}

/**
 * The settings that enable the plugins of a marketplace. Claude Code loads each plugin in place, with
 * the components of its entry.
 */
export function marketplaceSettings(plugins: readonly LoadedPlugin[]) {
	const listed = plugins.flatMap(({ name, listing }) =>
		typeof listing === 'undefined' ? [] : [{ name, ...listing }],
	);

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
	return plugins.flatMap(({ root, listing }) =>
		typeof listing === 'undefined'
			? [{ type: 'local', path: root, skipMcpDiscovery: true } satisfies SdkPluginConfig]
			: [],
	);
}

/** Claude Code skips a plugin that it cannot load, without an error of the session. */
export function checkLoaded(
	plugins: readonly LoadedPlugin[],
	{ plugins: loaded, plugin_errors: errors = [] }: ObservedPlugins,
) {
	const names = new Set(loaded.map(({ name }) => name));
	const missing = plugins.find(({ name }) => !names.has(name));
	if (typeof missing === 'undefined') return;

	throw new PluginLoadError(
		missing.name,
		errors.map(({ plugin, message }) => `${plugin}: ${message}`),
	);
}
