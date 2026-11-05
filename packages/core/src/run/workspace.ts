import { createHash } from 'node:crypto';
import { cp, mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { toPosix } from '#posix.ts';

/** The agent works on a copy, so that `+workspace/` stays the same for every run. */
export async function prepareWorkspace(source: string | undefined) {
	const directory = await mkdtemp(join(tmpdir(), 'ascendo-'));
	if (typeof source !== 'undefined') await cp(source, directory, { recursive: true });
	return directory;
}

/** Keyed by POSIX path, so that the workspace changes name the same paths on every OS. */
export async function hashFiles(directory: string) {
	const entries = await readdir(directory, { recursive: true, withFileTypes: true });
	const files = entries
		.filter(entry => entry.isFile())
		.map(({ parentPath, name }) => join(parentPath, name));

	const hashes = await Promise.all(
		files.map(async path => {
			const content = await readFile(path);
			const hash = createHash('sha256').update(content).digest('hex');
			return [toPosix(relative(directory, path)), hash] as const;
		}),
	);
	return new Map(hashes);
}
