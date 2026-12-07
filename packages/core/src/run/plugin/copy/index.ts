import { chmod, constants, copyFile, readFile, stat } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';

import type { PluginFiles } from '#adapter/harness.ts';
import { compareCodeUnits } from '#order.ts';
import { toPosix } from '#posix.ts';
import {
	directoriesOf,
	layOutPlugin,
	type LoadedPlugin,
	type LoadedSource,
	type Placement,
} from '#run/plugin/layout.ts';
import { settleAll } from '#run/settle.ts';

import { mergeFiles } from './merge.ts';

/** A read-only copy of a plugin. It holds the one snapshot of its bytes that every scope and digest reads. */
export interface PluginCopy extends LoadedPlugin {
	/** The POSIX path of the plugin root below the copy of the source, `+plugins/`, such as `plugins/tracker`. */
	readonly copy: string;
	/** The listed files of the copy with their bytes, as the `scope` of a harness takes them. */
	readonly contents: PluginFiles;
}

/**
 * One read-only copy of the plugin source, which every session of the invocation loads. Each plugin
 * keeps its path below the source so that a harness loads the copy as it would load the source. An
 * edit of a plugin during the invocation thus changes no session, no scope, and no key: each plugin
 * is read once from its copy. `directory` is in the directory of the invocation so that a harness
 * can hard-link the files.
 */
export async function copyPlugins<Loaded extends LoadedPlugin>(
	{ root, files, plugins }: LoadedSource<Loaded>,
	directory: string,
) {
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

	return await settleAll(plugins.map(async plugin => await readCopy(plugin, root, directory)));
}

/** The plugin in the copy of its source, which is at `to` instead of `from`. It includes its bytes. */
async function readCopy<Loaded extends LoadedPlugin>(plugin: Loaded, from: string, to: string) {
	const copy = toPosix(relative(from, plugin.root));
	const root = join(to, copy);
	const { listing } = plugin;
	const copied =
		typeof listing === 'undefined'
			? { ...plugin, root }
			: { ...plugin, root, listing: { ...listing, root: to } };
	// A plugin at the root of its marketplace has the copy itself as its root. The name of its
	// directory comes from the source.
	const contents = await readPluginFiles(copied, basename(plugin.root));
	return { ...copied, copy, contents } satisfies PluginCopy;
}

/** The listed files of a plugin with their bytes, sorted by path, as the `scope` of a harness takes them. */
async function readPluginFiles({ name, root, files, listing }: LoadedPlugin, directory: string) {
	const contents = await Promise.all(
		files
			.toSorted(compareCodeUnits)
			.values()
			.map(async file => [file, await readFile(join(root, file))] as const),
	);
	const plugin = {
		name,
		directory,
		files: new Map(contents),
	} satisfies PluginFiles;
	return typeof listing === 'undefined'
		? plugin
		: ({ ...plugin, entry: listing.entry } satisfies PluginFiles);
}

/** A hard link would pass on an edit in place, so the bytes are copied, or cloned where the volume can. */
async function copyReadOnly({ from, to }: Placement) {
	await copyFile(from, to, constants.COPYFILE_FICLONE);
	const { mode } = await stat(to);
	// oxlint-disable-next-line no-bitwise -- clears the write permissions and keeps the others
	await chmod(to, mode & 0o555);
}
