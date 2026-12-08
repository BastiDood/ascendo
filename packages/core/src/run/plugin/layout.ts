import { mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';

import { ancestorsOf, directoryOf } from '#posix.ts';
import type { PluginRoot } from '#run/history/index.ts';
import { settleAll } from '#run/settle.ts';

import type { ListedFiles } from './list/index.ts';
import type { Listing } from './marketplace.ts';

/** A plugin at its root and what it consists of there. */
export interface LoadedPlugin extends PluginRoot, ListedFiles {
	/** Absent for a plugin that no marketplace lists. */
	readonly listing?: Listing;
}

/** The plugins of one source. */
export interface LoadedSource<Loaded extends LoadedPlugin = LoadedPlugin> {
	/** The directory of the marketplace, or the parent of the one plugin. */
	readonly root: string;
	/** The files that belong to no plugin but tell a harness where each one is, as POSIX paths below `root`. */
	readonly files: readonly string[];
	readonly plugins: readonly Loaded[];
}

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
		Array.from(
			directories.difference(parents),
			async path => await mkdir(join(target, path), { recursive: true }),
		),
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
