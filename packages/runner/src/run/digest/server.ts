import { posix } from 'node:path';

import type { ToolFile } from '#suite/servers.ts';

import { digestSources, digestValue, type Entry } from './hash.ts';
import type { ModuleGraph } from './modules.ts';

/** A change to permitted SQL invalidates Sessions that executed a handler. */
export const HANDLER_SQL_VERSION = 1;

/** Tool directories own their private files. Imports decide which digests cover shared files. */
export function serverDigests(
	modules: ModuleGraph,
	root: string,
	tools: readonly ToolFile[],
	entries: readonly Entry[],
) {
	const prefix = `${root}/`;
	const shared = `${prefix}_shared/`;
	const common = new Set<string>();
	const directories = new Map(
		tools
			.values()
			.map(tool => [posix.dirname(tool.handler), { tool, roots: new Set<string>() }]),
	);
	const files = new Map<string, Entry>();
	for (const entry of entries) {
		const { path } = entry;
		files.set(path, entry);
		if (!path.startsWith(prefix) || path.startsWith(shared)) continue;

		const slash = path.indexOf('/', prefix.length);
		if (slash === -1) {
			common.add(path);
			continue;
		}

		const owned = directories.get(path.slice(0, slash));
		if (typeof owned === 'undefined' || path === owned.tool.manifest) common.add(path);
		else owned.roots.add(path);
	}

	// A manifest, schema, or Resource can reach a file inside a Tool directory.
	const digest = digestOf(common);
	const handlers = new Map<string, string>();
	for (const { tool, roots } of directories.values()) {
		for (const path of roots) if (common.has(path)) roots.delete(path);

		const sources = digestOf(roots, common);
		handlers.set(tool.handler, digestValue({ sources, sql: HANDLER_SQL_VERSION }));
	}
	return { common: digest, handlers };

	function digestOf(paths: Set<string>, covered?: ReadonlySet<string>) {
		const resolutions = modules.trace(paths, covered);
		const reached = paths
			.values()
			.map(path => {
				const entry = files.get(path);
				if (typeof entry === 'undefined') {
					throw new TypeError(`Missing digest of \`${path}\`.`);
				}
				return entry;
			})
			.toArray();
		return digestSources(reached, resolutions);
	}
}
