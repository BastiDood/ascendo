import { createHash } from 'node:crypto';
import { cp, readFile } from 'node:fs/promises';
import { relative } from 'node:path';

import { toPosix } from '#posix.ts';
import { listFiles } from '#run/files.ts';
import { TemporaryDirectory } from '#run/temporary.ts';

/** The agent works on a copy at `path`, so that `+workspace/` stays the same for every run. */
export async function prepareWorkspace(path: string, source: string | undefined) {
	await using guard = new AsyncDisposableStack();
	const workspace = guard.use(await TemporaryDirectory.at(path));
	if (typeof source !== 'undefined') await cp(source, workspace.path, { recursive: true });

	// The caller owns the directory once it is returned.
	guard.move();
	return workspace;
}

/** Keyed by POSIX path, so that the workspace changes name the same paths on every OS. */
export async function hashFiles(directory: string) {
	const files = await listFiles(directory);
	const hashes = await Promise.all(
		files.map(async path => {
			const content = await readFile(path);
			const hash = createHash('sha256').update(content).digest('hex');
			return [toPosix(relative(directory, path)), hash] as const;
		}),
	);

	return new Map(hashes);
}
