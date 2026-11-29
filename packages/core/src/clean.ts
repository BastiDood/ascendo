import { rm } from 'node:fs/promises';

import { reportsDirectory } from './artifacts.ts';

/**
 * Deletes the reports, the only output that Ascendo never deletes itself. The store stays, because
 * every complete `full` invocation prunes it.
 */
export async function clean(root: string) {
	const directory = reportsDirectory(root);
	await rm(directory, { recursive: true, force: true });
	return directory;
}
