import { posix } from 'node:path';

import type { DatabaseProvider } from '@ascendo/core/database';
import type { ToolDefinition } from '@ascendo/core/harness';

import { digestOrdered, digestSources, digestValue, type Entry } from '#digest.ts';
import type { ServerFiles, ToolFile } from '#inventory/servers.ts';
import { digestWithImports, SourceFiles, type ModuleGraph } from '#sources/index.ts';

/** A change to permitted SQL invalidates Sessions that executed a handler. */
const HANDLER_SQL_VERSION = 1;

/** Adapter upgrades alone preserve the digest. Raw SQLite has no adapter. */
export function digestDatabase(adapter: Pick<DatabaseProvider, 'id' | 'settings'> | undefined) {
	if (typeof adapter === 'undefined') return null;

	const { id, settings = {} } = adapter;
	return digestValue({ id, settings });
}

interface ServerDigestInputs {
	readonly catalog: readonly ToolDefinition[];
	readonly database: string | null;
}

/** Read one snapshot for both the full Pin definition and selective Session reuse. */
export async function digestServer(
	modules: ModuleGraph,
	suite: string,
	{ id, tools }: Pick<ServerFiles, 'id' | 'tools'>,
	{ catalog: listing, database }: ServerDigestInputs,
) {
	const root = `+servers/${id}`;
	const {
		digest: sources,
		external,
		entries,
	} = await digestWithImports(modules, new SourceFiles(), suite, [root]);
	const catalog = digestOrdered(listing);
	const full = digestValue({ catalog, database, sources, sql: HANDLER_SQL_VERSION });
	const { common, handlers } = handlerDigests(modules, root, tools, entries);
	return { full, external, handlers, digest: digestValue({ catalog, database, common }) };
}

/** Tool directories own their private files. Imports decide which digests cover shared files. */
export function handlerDigests(
	modules: ModuleGraph,
	root: string,
	tools: Iterable<ToolFile>,
	entries: Iterable<Entry>,
) {
	const prefix = `${root}/`;
	const shared = `${prefix}_shared/`;
	const common = new Set<string>();
	const directories = new Map(
		Iterator.from(tools).map(tool => [
			posix.dirname(tool.handler),
			{ tool, roots: new Set<string>() },
		]),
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
		const reached = paths.values().map(path => {
			const entry = files.get(path);
			if (typeof entry === 'undefined') {
				throw new TypeError(`Missing digest of \`${path}\`.`);
			}
			return entry;
		});
		return digestSources(reached, resolutions);
	}
}
