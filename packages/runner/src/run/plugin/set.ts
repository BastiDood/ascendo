import type { PluginScope } from '@ascendo/core/harness';

import type { Condition } from '#run/condition.ts';
import type { Invocation } from '#run/invocation.ts';

import type { PluginDigests } from './scope.ts';

/**
 * The plugins of `set` in set order, none in the baseline condition; discovery checked that the source
 * has each.
 */
export function loadedPlugins(
	plugins: Invocation['plugins'],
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

/** A plugin of a set with its digests. */
interface DigestedPlugin {
	readonly scope: Pick<PluginScope, 'executes'>;
	readonly digests: Pick<PluginDigests, 'full' | 'surface' | 'scope'>;
}

/**
 * The surface digest and the scope digest of each plugin of a set in set order. A process of a
 * plugin can read the files of every plugin of the session. When any plugin of the set runs code,
 * every plugin of the set has its full digest as its surface digest.
 */
export function surfaceDigests(set: readonly DigestedPlugin[]) {
	const executes = set.some(({ scope }) => scope.executes);
	return set.values().map(({ digests }) => ({
		surface: executes ? digests.full : digests.surface,
		scope: digests.scope,
	}));
}
