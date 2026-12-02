import { rm } from 'node:fs/promises';

import { reportsDirectory } from './artifacts.ts';

/**
 * Deletes the reports. The store stays, because it costs money to rebuild. The generated types stay,
 * because `sync` owns them.
 */
export async function clean(root: string) {
	const directory = reportsDirectory(root);
	await rm(directory, { recursive: true, force: true });
	return directory;
}
