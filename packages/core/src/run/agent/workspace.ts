import { createHash } from 'node:crypto';
import { cp, mkdir } from 'node:fs/promises';
import { relative } from 'node:path';

import { toPosix } from '#posix.ts';
import { listFiles } from '#run/files.ts';
import type { SessionPaths } from '#run/homes.ts';
import { TemporaryDirectory } from '#run/temporary.ts';

/**
 * An empty home whose working directory holds a copy of `source`, so that no state of an earlier
 * run reaches the session and `+workspace/` stays the same for every run.
 */
export async function prepareHome({ home, cwd }: SessionPaths, source: string | undefined) {
	await using guard = new AsyncDisposableStack();
	const directory = guard.use(await TemporaryDirectory.at(home));
	await mkdir(cwd);
	if (typeof source !== 'undefined') await cp(source, cwd, { recursive: true });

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
