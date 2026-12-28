import { join, resolve } from 'node:path';

import { posixBelow } from '@ascendo/adapter/paths';
import { PluginSourceError } from '@ascendo/adapter/plugin';
import type { MarketplaceEntry } from '@ascendo/core/harness';
import { z } from 'zod';

type Entry = z.infer<typeof Entry>;
/** The fields of an entry that place the plugin; its manifest fields stay unparsed here. */
const Entry = z.looseObject({
	name: z.string().min(1),
	source: z.union([z.string(), z.looseObject({})]),
}) satisfies z.ZodType<MarketplaceEntry>;

type Marketplace = z.infer<typeof Marketplace>;
/** The fields of `marketplace.json` that a run reads; the rest stays unparsed. */
export const Marketplace = z.looseObject({
	name: z.string().min(1),
	metadata: z.looseObject({ pluginRoot: z.string().exactOptional() }).exactOptional(),
	plugins: z.array(Entry),
});

/** The directory of a plugin of the marketplace at `root`. An offline run cannot fetch a remote source. */
export function directoryOfEntry(
	root: string,
	{ metadata }: Pick<Marketplace, 'metadata'>,
	{ name, source }: Entry,
) {
	if (typeof source !== 'string') {
		throw new PluginSourceError(
			name,
			'has a remote source, which an offline run cannot fetch.',
		);
	}

	const isPath = source === '.' || source.startsWith('./');
	const base = isPath ? '.' : metadata?.pluginRoot;
	if (typeof base === 'undefined') {
		throw new PluginSourceError(
			name,
			`has the source \`${source}\`, which starts with no \`./\` in a marketplace without \`metadata.pluginRoot\`. No harness loads it.`,
		);
	}

	const directory = resolve(root, join(base, source));
	if (typeof posixBelow(root, directory) !== 'undefined') return directory;
	throw new PluginSourceError(
		name,
		`has the source \`${source}\`, which is outside the marketplace.`,
	);
}
