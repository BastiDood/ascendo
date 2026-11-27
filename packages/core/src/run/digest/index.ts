import { readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { z } from 'zod';

import { toPosix } from '#posix.ts';
import { ifExists, listFiles } from '#run/files.ts';

import { digestEntries, hashFile } from './hash.ts';
import type { ModuleGraph } from './modules.ts';

export { digestValue } from './hash.ts';
export { ImportRecorder } from './modules.ts';

/** `digestPaths` that also covers the suite modules that the modules at `paths` import from elsewhere. */
export async function digestWithImports(
	modules: ModuleGraph,
	directory: string,
	paths: readonly string[],
) {
	return await digestPaths(directory, [...paths, ...modules.importsBeyond(directory, paths)]);
}

/** The digest of the files at `paths` below `root`; a missing path counts as empty. */
export async function digestPaths(root: string, paths: readonly string[]) {
	const files = await Promise.all(paths.map(async path => await filesAt(join(root, path))));
	// Each file hashes as soon as it is read, so that only the files in flight hold their bytes.
	const entries = await Promise.all(
		files.flat().map(async file => ({
			path: toPosix(relative(root, file)),
			hash: hashFile(await readFile(file)),
		})),
	);

	return digestEntries(entries);
}

async function filesAt(path: string) {
	const entry = await ifExists(async () => await stat(path));
	if (typeof entry === 'undefined') return [];

	return entry.isDirectory() ? await listFiles(path) : [path];
}

// The installed Agent SDK has a version, or the installation is broken.
const Manifest = z.object({ version: z.string() });

/** The version of the Agent SDK, which pins the version of Claude Code and so its system prompt and tools. */
export async function harnessVersion() {
	const entry = import.meta.resolve('@anthropic-ai/claude-agent-sdk');
	const manifest: unknown = JSON.parse(await readFile(new URL('package.json', entry), 'utf8'));
	const { version } = Manifest.parse(manifest);
	return version;
}
