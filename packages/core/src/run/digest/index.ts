import { readFile, stat } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { toPosix } from '#posix.ts';
import { ifExists, listFiles } from '#run/files.ts';

import { digestEntries, digestValue, hashFile } from './hash.ts';
import type { ModuleGraph } from './modules.ts';

export { digestEntries, digestValue, hashFile } from './hash.ts';
export { ImportRecorder, type ModuleGraph } from './modules.ts';

/** `digestPaths` that also covers the modules that the modules at `paths` import from elsewhere. */
export async function digestWithImports(
	modules: ModuleGraph,
	directory: string,
	paths: readonly string[],
) {
	const { external, loaded, resolutions } = modules.dependencies(directory, paths);
	const files = await digestPaths(directory, [...paths, ...external], loaded);
	return resolutions.length === 0 ? files : digestValue({ files, resolutions });
}

/** The digest of the files at `paths` below `root`; a missing path counts as empty. */
export async function digestPaths(
	root: string,
	paths: readonly string[],
	loaded?: ReadonlyMap<string, string>,
) {
	const files = new Set(loaded?.keys());
	const remaining = paths
		.values()
		.map(path => resolve(root, path))
		.filter(path => !files.has(path));

	const found = await Promise.all(remaining.map(async path => await filesAt(path)));
	for (const group of found) for (const file of group) files.add(file);

	// Each file hashes as soon as it is read, so that only the files in flight hold their bytes.
	const entries = await Promise.all(
		files.values().map(async file => ({
			path: toPosix(relative(root, file)),
			hash: loaded?.get(file) ?? hashFile(await readFile(file)),
		})),
	);

	return digestEntries(entries);
}

async function filesAt(path: string) {
	const entry = await ifExists(async () => await stat(path));
	if (typeof entry === 'undefined') return [];

	return entry.isDirectory() ? await listFiles(path) : [path];
}
