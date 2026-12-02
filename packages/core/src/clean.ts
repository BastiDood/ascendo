import { rm } from 'node:fs/promises';

import { logsDirectory, reportsDirectory } from './artifacts.ts';

/**
 * Deletes the reports and the raw session logs, which no invocation reads. Returns their directories.
 * The store stays, because it costs money to rebuild. The generated types stay, because `sync` owns them.
 */
export async function clean(root: string) {
	const directories = [reportsDirectory(root), logsDirectory(root)];
	await Promise.all(
		directories.map(async directory => {
			await rm(directory, { recursive: true, force: true });
		}),
	);
	return directories;
}
