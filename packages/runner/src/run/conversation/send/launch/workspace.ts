import { mkdir } from 'node:fs/promises';

import { copyTree } from '#files/index.ts';
import { emptySessionDirectories, type SessionPaths } from '#run/conversation/homes.ts';

/**
 * An empty home whose working directory holds a copy of `source`. The home also has an empty state
 * directory. No state of an earlier run then reaches the session. `+workspace/` then stays the same
 * for every run.
 */
export async function prepareHome(
	resources: AsyncDisposableStack,
	paths: SessionPaths,
	source: string | undefined,
) {
	const { cwd } = paths;
	await emptySessionDirectories(resources, paths);
	await mkdir(cwd);
	if (typeof source !== 'undefined') {
		await copyTree(source, cwd);
	}
}
