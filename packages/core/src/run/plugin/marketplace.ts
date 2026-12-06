import { join, resolve } from 'node:path';

import type { JsonObject } from 'type-fest';
import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { posixBelow } from '#posix.ts';

/** The fields of an entry that place the plugin; its manifest fields stay unparsed here. */
const Entry = z
	.object({
		name: z.string().min(1),
		source: z.union([z.string(), z.record(z.string(), z.json())]),
	})
	.catchall(z.json());

/** The fields of `marketplace.json` that a run reads; the rest stays unparsed. */
export const Marketplace = z.looseObject({
	name: z.string().min(1),
	metadata: z.looseObject({ pluginRoot: z.string().exactOptional() }).exactOptional(),
	plugins: z.array(Entry),
});

/** How a marketplace lists a plugin. */
export interface Listing {
	readonly marketplace: string;
	/** The directory of the marketplace, at or above the plugin. */
	readonly root: string;
	/** The entry of the plugin, as `marketplace.json` has it. */
	readonly entry: JsonObject;
}

/** A subclass carries the fields of its problem. */
export class PluginSourceError extends AscendoError {
	override readonly name: string = 'PluginSourceError';
	readonly plugin: string;

	constructor(plugin: string, problem: string, options?: ErrorOptions) {
		super(`Plugin ${plugin} ${problem}`, options);
		this.plugin = plugin;
	}
}

/** The directory of a plugin of the marketplace at `root`. An offline run cannot fetch a remote source. */
export function directoryOfEntry(
	root: string,
	{ metadata }: Pick<z.infer<typeof Marketplace>, 'metadata'>,
	{ name, source }: z.infer<typeof Entry>,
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
			`has the source ${source}, which starts with no ./ in a marketplace without metadata.pluginRoot, so no harness loads it.`,
		);
	}

	const directory = resolve(root, join(base, source));
	if (typeof posixBelow(root, directory) !== 'undefined') return directory;
	throw new PluginSourceError(
		name,
		`has the source ${source}, which is outside the marketplace.`,
	);
}
