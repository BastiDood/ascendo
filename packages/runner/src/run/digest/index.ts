import { readFile, stat } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { toPosix } from '@ascendo/adapter/paths';

import { ifExists, listLinkedFiles } from '#run/files.ts';

import { digestEntries, digestSources, hashFile, workspaceHashes, type Entry } from './hash.ts';
import type { ModuleGraph } from './modules.ts';

export { digestOpen, digestOrdered, digestValue, encodeReach, sameValue } from './hash.ts';
export { digestEntries, digestSources, hashFile, type Entry };
export { ImportRecorder } from './modules.ts';
export type { ModuleGraph };

/** Overlapping source digests share directory listings and content hashes. */
export class SourceFiles {
	readonly paths = new Memo(filesAt);
	readonly hashes = new Memo(async (file: string) => hashFile(await readFile(file)));
}

/** The digest of a set of files and their imports. */
export interface SourceDigest {
	readonly digest: string;
	/** The absolute paths of the files that it covers only through an import. */
	readonly external: readonly string[];
}

interface ListedSources extends SourceDigest {
	/** Every file that the digest covers. */
	readonly entries: readonly Entry[];
}

/** Digest the files at `paths` and the modules they import. */
export async function digestWithImports(
	modules: ModuleGraph,
	sources: SourceFiles,
	directory: string,
	paths: readonly string[],
) {
	const { external, loaded, resolutions } = modules.dependencies(directory, paths);
	const entries = await entriesAt(
		directory,
		{ loaded, sources },
		Iterator.concat(paths, external),
	);
	return {
		digest: digestSources(entries, resolutions),
		external,
		entries,
	} satisfies ListedSources;
}

export interface WorkspaceSnapshot {
	readonly directory: string;
	readonly hashes: ReadonlyMap<string, string>;
}

/** A copied start uses portable hashes for reuse and exact hashes for Workspace changes. */
export async function digestWorkspace(root: string) {
	const hashes = new Map<string, string>();
	const files = await listLinkedFiles(root);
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

interface SourceOptions {
	readonly loaded: ReadonlyMap<string, string>;
	readonly sources: SourceFiles;
}

async function entriesAt(
	root: string,
	{ loaded, sources }: SourceOptions,
	paths: Iterable<string>,
) {
	const files = new Set(loaded.keys());
	const found = await Promise.all(
		Iterator.from(paths)
			.map(path => resolve(root, path))
			.filter(path => !files.has(path))
			.map(async path => await sources.paths.get(path)),
	);
	for (const group of found) for (const file of group) files.add(file);

	// Each file hashes as soon as it is read, so that only the files in flight hold their bytes.
	return await Promise.all(
		files.values().map(async file => {
			let hash = loaded.get(file);
			hash ??= await sources.hashes.get(file);
			return { path: toPosix(relative(root, file)), hash } satisfies Entry;
		}),
	);
}

async function filesAt(path: string) {
	const entry = await ifExists(async () => await stat(path));
	if (typeof entry === 'undefined') return [];

	return entry.isDirectory() ? await listLinkedFiles(path) : [path];
}
