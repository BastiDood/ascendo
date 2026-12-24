import { readFile, stat } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { toPosix } from '@ascendo/adapter/paths';
import type { DatabaseProvider } from '@ascendo/core/database';
import type { ToolDefinition } from '@ascendo/core/harness';

import { ifExists, listFiles } from '#run/files.ts';
import type { ServerFiles } from '#suite/servers.ts';

import {
	digestOrdered,
	digestEntries,
	digestSources,
	digestValue,
	hashFile,
	workspaceHashes,
} from './hash.ts';
import type { ModuleGraph } from './modules.ts';
import { HANDLER_SQL_VERSION, serverDigests } from './server.ts';

export {
	digestEntries,
	digestOpen,
	digestValue,
	encodeReach,
	hashFile,
	sameValue,
} from './hash.ts';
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
	sources: SourceFiles | undefined,
	paths: readonly string[],
) {
	const { external, loaded, resolutions } = modules.dependencies(directory, paths);
	const entries = await entriesAt(
		directory,
		{ loaded, sources },
		Iterator.concat(paths, external),
	);
	return digestSources(entries, resolutions);
}

export interface WorkspaceSnapshot {
	readonly directory: string;
	readonly hashes: ReadonlyMap<string, string>;
}

/** A copied start uses portable hashes for reuse and exact hashes for Workspace changes. */
export async function digestWorkspace(root: string) {
	const hashes = new Map<string, string>();
	const files = await listFiles(root);
	const entries = await Promise.all(
		files.values().map(async file => {
			const path = toPosix(relative(root, file));
			const { exact, portable } = workspaceHashes(await readFile(file));
			hashes.set(path, exact);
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
	const paths = [root];
	const { external, loaded, resolutions } = modules.dependencies(suite, paths);
	const entries = await entriesAt(suite, { loaded }, Iterator.concat(paths, external));
	const sources = digestSources(entries, resolutions);
	const catalog = digestOrdered(listing);
	const full = digestValue({ catalog, database, sources, sql: HANDLER_SQL_VERSION });
	const { common, handlers } = serverDigests(modules, root, tools, entries);
	return { full, handlers, digest: digestValue({ catalog, database, common }) };
}

interface SourceOptions {
	readonly loaded: ReadonlyMap<string, string>;
	readonly sources?: SourceFiles | undefined;
}

async function entriesAt(
	root: string,
	{ loaded, sources }: SourceOptions,
	paths: Iterable<string>,
) {
	const files = new Set(loaded.keys());
	const remaining = Iterator.from(paths)
		.map(path => resolve(root, path))
		.filter(path => !files.has(path));

	const found = await Promise.all(
		remaining.map(async path => {
			const pending = sources?.paths.get(path) ?? filesAt(path);
			return await pending;
		}),
	);
	for (const group of found) for (const file of group) files.add(file);

	// Each file hashes as soon as it is read, so that only the files in flight hold their bytes.
	const entries = await Promise.all(
		files.values().map(async file => {
			let hash = loaded.get(file);
			if (typeof hash === 'undefined') hash = await sources?.hashes.get(file);
			hash ??= hashFile(await readFile(file));
			return { path: toPosix(relative(root, file)), hash };
		}),
	);

	return entries;
}

async function filesAt(path: string) {
	const entry = await ifExists(async () => await stat(path));
	if (typeof entry === 'undefined') return [];

	return entry.isDirectory() ? await listFiles(path) : [path];
}
