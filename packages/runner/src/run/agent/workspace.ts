import { createHash } from 'node:crypto';
import { constants, cp, mkdir } from 'node:fs/promises';
import { relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';

import { listFiles } from '#run/files.ts';
import { emptySessionDirectories, type SessionPaths } from '#run/homes.ts';

/**
 * An empty home whose working directory holds a copy of `source`. The home also has an empty state
 * directory. No state of an earlier run then reaches the session. `+workspace/` then stays the same
 * for every run.
 */
export async function prepareHome(paths: SessionPaths, source: string | undefined) {
	const { cwd } = paths;
	await using guard = new AsyncDisposableStack();
	const directory = guard.use(await emptySessionDirectories(paths));
	await mkdir(cwd);
	if (typeof source !== 'undefined') {
		await cp(source, cwd, { recursive: true, mode: constants.COPYFILE_FICLONE });
	}

	// The caller owns the home once it is returned.
	guard.move();
	return directory;
}

/** Keyed by POSIX path, so that the workspace changes name the same paths on every OS. */
export async function hashFiles(directory: string, read: (path: string) => Promise<Buffer>) {
	const files = await listFiles(directory);
	const hashes = await Promise.all(
		files.map(async path => {
			const content = await read(path);
			const hash = createHash('sha256').update(content).digest('hex');
			return [toPosix(relative(directory, path)), hash] as const;
		}),
	);

	return new Map(hashes);
}
