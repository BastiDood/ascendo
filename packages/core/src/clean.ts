import { rm } from 'node:fs/promises';

import { runsDirectory } from './results.ts';

/** Deletes the results of every invocation; the generated types stay, because only `sync` owns them. */
export async function clean(root: string) {
	const directory = runsDirectory(root);
	await rm(directory, { recursive: true, force: true });
	return directory;
}
