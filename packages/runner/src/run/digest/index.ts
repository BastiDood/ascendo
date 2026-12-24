import { readFile, stat } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { posixBelow, toPosix } from '@ascendo/adapter/paths';
import type { DatabaseProvider } from '@ascendo/core/database';
import type { ToolDefinition } from '@ascendo/core/harness';

import { ifExists, listFiles } from '#run/files.ts';
import type { ServerFiles } from '#suite/servers.ts';

import {
	digestCatalog,
	digestEntries,
	digestSources,
	digestValue,
	hashFile,
	workspaceHashes,
} from './hash.ts';
import type { ModuleGraph } from './modules.ts';
import { HANDLER_SQL_VERSION, serverDigests } from './server.ts';

export { digestEntries, digestOpen, digestValue, hashFile } from './hash.ts';
export { ImportRecorder, type ModuleGraph } from './modules.ts';

/** Overlapping source digests share directory listings and content hashes. */
export class SourceFiles {
	readonly paths = new Memo(filesAt);
	readonly hashes = new Memo(async (file: string) => hashFile(await readFile(file)));
}

/** Digest the files at `paths` and the modules they import. */
export async function digestWithImports(
	modules: ModuleGraph,
	directory: string,
	paths: readonly string[],
	sources?: SourceFiles,
) {
	const { external, loaded, resolutions } = modules.dependencies(directory, paths);
	const entries = await entriesAt(directory, [...paths, ...external], { loaded, sources });
	return digestSources(entries, resolutions);
}

export interface WorkspaceSnapshot {
	readonly directory: string;
	readonly hashes: ReadonlyMap<string, string>;
}

/** Digest a start or Recording once. Only Workspace files participate in change detection. */
export async function digestSnapshot(root: string, paths: readonly string[], workspace: string) {
	const hashes = new Map<string, string>();
	const groups = await Promise.all(paths.map(async path => await filesAt(resolve(root, path))));
	const entries = await Promise.all(
		groups
			.values()
			.flatMap(group => group.values())
			.map(async file => {
				const path = toPosix(relative(root, file));
				const name = posixBelow(workspace, file);
				const bytes = await readFile(file);
				if (typeof name === 'undefined') return { path, hash: hashFile(bytes) };

				const { exact, portable } = workspaceHashes(bytes);
				hashes.set(name, exact);
				return { path, hash: portable };
			}),
	);
	return { digest: digestEntries(entries), hashes };
}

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
	const { external, loaded, resolutions } = modules.dependencies(suite, [root]);
	const entries = await entriesAt(suite, [root, ...external], { loaded });
	const sources = digestSources(entries, resolutions);
	const catalog = digestCatalog(listing);
	const full = digestValue({ catalog, database, sources, sql: HANDLER_SQL_VERSION });
	const { common, handlers } = serverDigests(modules, root, tools, entries);
	return { full, handlers, digest: digestValue({ catalog, database, common }) };
}

interface SourceOptions {
	readonly loaded?: ReadonlyMap<string, string>;
	readonly sources?: SourceFiles | undefined;
}

async function entriesAt(
	root: string,
	paths: readonly string[],
	{ loaded, sources }: SourceOptions = {},
) {
	const files = new Set(loaded?.keys());
	const remaining = paths
		.values()
		.map(path => resolve(root, path))
		.filter(path => !files.has(path));

	const found = await Promise.all(
		remaining.map(async path => await (sources?.paths.get(path) ?? filesAt(path))),
	);
	for (const group of found) for (const file of group) files.add(file);

	// Each file hashes as soon as it is read, so that only the files in flight hold their bytes.
	const entries = await Promise.all(
		files.values().map(async file => ({
			path: toPosix(relative(root, file)),
			hash:
				loaded?.get(file) ??
				(await sources?.hashes.get(file)) ??
				hashFile(await readFile(file)),
		})),
	);

	return entries;
}

async function filesAt(path: string) {
	const entry = await ifExists(async () => await stat(path));
	if (typeof entry === 'undefined') return [];

	return entry.isDirectory() ? await listFiles(path) : [path];
}
