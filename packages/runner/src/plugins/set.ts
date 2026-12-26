import type { Condition } from '@ascendo/reporter';

import type { PluginDigests } from './scope/index.ts';

/**
 * The plugins of `set` in set order, none in the baseline condition; discovery checked that the source
 * has each.
 */
export function loadedPlugins<Plugin>(
	plugins: ReadonlyMap<string, Plugin>,
	condition: Condition,
	set: readonly string[],
) {
	switch (condition) {
		case 'baseline':
			return [];
		case 'plugin':
			return set.map(name => {
				const plugin = plugins.get(name);
				if (typeof plugin === 'undefined') {
					throw new TypeError(`The plugin source has no plugin \`${name}\`.`);
				}
				return plugin;
			});
	}
}

/** The digests of a plugin that decide its part of a Chain Key. */
export type SurfaceInputs = Pick<PluginDigests, 'full' | 'surface' | 'scope' | 'opaque'>;

/**
 * The surface digest and the scope digest of each plugin of a set in set order, beside the plugin. A process of a
 * plugin can read the files of every plugin of the session. When any plugin of the set is opaque,
 * every plugin of the set has its full digest as its surface digest.
 */
export function surfaceDigests<Plugin extends SurfaceInputs>(set: readonly Plugin[]) {
	const executes = set.some(({ opaque }) => opaque);
	return set.values().map(plugin => {
		const { full, surface, scope } = plugin;
		return { plugin, link: { surface: executes ? full : surface, scope } };
	});
}
