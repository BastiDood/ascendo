import { mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';

import type { PluginRoot } from '#run/history/index.ts';
import { settleAll } from '#run/settle.ts';

import { ancestorsOf } from './ancestors.ts';
import type { PluginFiles } from './list/index.ts';

/** A plugin at its root, with what it consists of there. */
export interface LoadedPlugin extends PluginRoot, PluginFiles {}

/** Where a file of a plugin goes. */
export interface Placement {
	/** The POSIX path of the file below the plugin. */
	readonly file: string;
	readonly from: string;
	readonly to: string;
}

/**
 * Lays out the plugin at `target`: `place` puts each file there. The directories are new, and each
 * directory of packages is a link to the original.
 */
export async function layOutPlugin(
	{ root, files, packages }: LoadedPlugin,
	target: string,
	place: (placement: Placement) => Promise<void>,
) {
	await settleAll(
		directoriesOf({ files, packages }).map(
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

/** The root of the plugin as `.`, and each directory below it that holds a file or a link. */
export function directoriesOf({ files, packages }: PluginFiles) {
	return [...new Set([...files, ...packages].flatMap(path => ancestorsOf(path, '.')))];
}
