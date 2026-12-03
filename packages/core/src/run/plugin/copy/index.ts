import { chmod, constants, copyFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { toPosix } from '#posix.ts';
import { digestPaths, digestValue } from '#run/digest/index.ts';
import {
	directoriesOf,
	layOutPlugin,
	type LoadedPlugin,
	type LoadedSource,
	type Placement,
} from '#run/plugin/layout.ts';
import { settleAll } from '#run/settle.ts';

import { mergeFiles } from './merge.ts';

/** A read-only copy of a plugin. */
export interface PluginCopy extends LoadedPlugin {
	/** The digest of the files of the copy and of the entry that lists it, which the session keys cover. */
	readonly digest: string;
}

/**
 * One read-only copy of the plugin source, which every session of the invocation loads. Each plugin
 * keeps its path below the source, so that a harness loads the copy as it would load the source. An
 * edit of a plugin during the invocation thus changes no session and no key. `directory` is in the
 * directory of the invocation, so that a harness can hard-link the files.
 */
export async function copyPlugins({ root, files, plugins }: LoadedSource, directory: string) {
	const merged = mergeFiles([
		{ path: '', files, packages: [] },
		...plugins.map(({ root: plugin, files: own, packages }) => ({
			path: toPosix(relative(root, plugin)),
			files: own,
			packages,
		})),
	]);
	await layOutPlugin({ root, ...merged }, directory, copyReadOnly);
	await settleAll(
		Array.from(directoriesOf(merged), async path => {
			await chmod(join(directory, path), 0o555);
		}),
	);

	return await settleAll(plugins.map(async plugin => await digestCopy(plugin, root, directory)));
}

/** The plugin in the copy of its source, which is at `to` instead of `from`. */
async function digestCopy({ listing, ...plugin }: LoadedPlugin, from: string, to: string) {
	const root = join(to, relative(from, plugin.root));
	const digest = await digestPaths(root, plugin.files);
	return typeof listing === 'undefined'
		? ({ ...plugin, root, digest } satisfies PluginCopy)
		: ({
				...plugin,
				root,
				listing: { ...listing, root: to },
				digest: digestValue({ files: digest, entry: listing.entry }),
			} satisfies PluginCopy);
}

/** A hard link would pass on an edit in place, so the bytes are copied, or cloned where the volume can. */
async function copyReadOnly({ from, to }: Placement) {
	await copyFile(from, to, constants.COPYFILE_FICLONE);
	const { mode } = await stat(to);
	// oxlint-disable-next-line no-bitwise -- clears the write permissions and keeps the others
	await chmod(to, mode & 0o555);
}
