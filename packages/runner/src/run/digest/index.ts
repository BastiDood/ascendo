import { readFile, stat } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';

import { ifExists, listFiles } from '#run/files.ts';
import { Memo } from '#run/memo.ts';
import type { ServerFiles } from '#suite/servers.ts';

import { digestEntries, digestSources, digestValue, hashFile } from './hash.ts';
import type { ModuleGraph } from './modules.ts';
import { serverDigests } from './server.ts';

export { digestEntries, digestValue, hashFile } from './hash.ts';
export { ImportRecorder, type ModuleGraph } from './modules.ts';

/** Overlapping source digests share directory listings and content hashes. */
export class SourceFiles {
	readonly paths = new Memo(filesAt);
	readonly hashes = new Memo(async (file: string) => hashFile(await readFile(file)));
}

/** `digestPaths` that also covers the modules that the modules at `paths` import from elsewhere. */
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

/** The digest of the files at `paths` below `root`; a missing path counts as empty. */
export async function digestPaths(root: string, paths: readonly string[]) {
	return digestEntries(await entriesAt(root, paths));
}

/** Read one snapshot for both the full Pin definition and selective Session reuse. */
export async function digestServer(
	modules: ModuleGraph,
	suite: string,
	{ id, tools }: Pick<ServerFiles, 'id' | 'tools'>,
	catalog: readonly unknown[],
) {
	const root = `+servers/${id}`;
	const { external, loaded, resolutions } = modules.dependencies(suite, [root]);
	const entries = await entriesAt(suite, [root, ...external], { loaded });
	const sources = digestSources(entries, resolutions);
	// JSON preserves the order of advertised fields and Tools.
	const listing = JSON.stringify(catalog);
	const full = digestValue({ catalog: listing, sources });
	const { common, handlers } = serverDigests(modules, root, tools, entries);
	return { full, handlers, digest: digestValue({ catalog: listing, common }) };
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
