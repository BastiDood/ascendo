import { mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';

import type { ListedFiles, LoadedPlugin } from '@ascendo/core/harness';

import { ancestorsOf, directoryOf } from '#paths.ts';
import { settleAll } from '#settle.ts';

/** Where a file of a plugin goes. */
export interface Placement {
	/** The POSIX path of the file below the plugin. */
	readonly file: string;
	readonly from: string;
	readonly to: string;
}

/**
 * Lays out the plugin at `target`: `place` puts each file there. The directories are new and each
 * directory of packages is a link to the original.
 */
export async function layOutPlugin(
	{ root, files, packages }: Pick<LoadedPlugin, 'root' | 'files' | 'packages'>,
	target: string,
	place: (placement: Placement) => Promise<void>,
) {
	const directories = directoriesOf({ files, packages });
	// A recursive `mkdir` makes the parents too. Only a directory that is no parent needs one.
	const parents = new Set(
		directories
			.values()
			.filter(path => path !== '')
			.map(path => directoryOf(path)),
	);
	await settleAll(
		directories
			.difference(parents)
			.values()
			.map(async path => await mkdir(join(target, path), { recursive: true })),
	);
	await settleAll([
		...files.map(async file => {
			await place({ file, from: join(root, file), to: join(target, file) });
		}),
		...packages.map(async path => {
			// Windows needs no privilege for a junction; other systems ignore the type.
			await symlink(join(root, path), join(target, path), 'junction');
		}),
	]);
}

/** The root of the plugin as an empty path and each directory below it that holds a file or a link. */
export function directoriesOf({ files, packages }: ListedFiles) {
	const directories = new Set(['']);
	for (const path of files) addParents(directories, path);

	for (const path of packages) addParents(directories, path);
	return directories;
}

/** Every parent of a known directory is known. The walk thus ends at the first one. */
function addParents(directories: Set<string>, path: string) {
	for (const directory of ancestorsOf(path)) {
		if (directories.has(directory)) return;
		directories.add(directory);
	}
}
