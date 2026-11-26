import { rm } from 'node:fs/promises';

import { cacheDirectory, reportsDirectory } from './artifacts.ts';

/** Deletes the cache and the reports; the generated types stay, because only `sync` owns them. */
export async function clean(root: string) {
	const directories = [cacheDirectory(root), reportsDirectory(root)];
	await Promise.all(
		directories.map(async directory => await rm(directory, { recursive: true, force: true })),
	);

	return directories;
}
