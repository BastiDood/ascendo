import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';

import { compareCodeUnits } from '@ascendo/adapter/order';
import { toPosix } from '@ascendo/adapter/paths';
import { directoriesOf, layOutPlugin } from '@ascendo/adapter/plugin';
import { settleAll } from '@ascendo/adapter/settle';
import type { LoadedPlugin, PluginFiles } from '@ascendo/core/harness';

import type { LoadedSource } from '#run/plugin/loaded.ts';

import { mergeFiles } from './merge.ts';

/** A read-only copy of a plugin. It holds the one snapshot of its bytes that every scope and digest reads. */
export interface PluginCopy extends LoadedPlugin {
	/** The POSIX path of the plugin root below the copy of the source, `+plugins/`, such as `plugins/tracker`. */
	readonly copy: string;
	/** The listed files of the copy with their bytes as the `scope` of a harness takes them. */
	readonly contents: PluginFiles;
}

/**
 * One read-only copy of the plugin source, which every session of the invocation loads. Each plugin
 * keeps its path below the source. A harness therefore loads the copy as it would load the source.
 * Each file is read once when it is copied. An edit of a plugin during the invocation therefore
 * changes no session, no scope, and no key. `directory` is in the directory of the invocation. A
 * harness can therefore hard-link the files.
 */
export async function copyPlugins<Loaded extends LoadedPlugin>(
	{ root, files, plugins }: LoadedSource<Loaded>,
	directory: string,
) {
	const merged = mergeFiles([
		{ path: '', files, packages: [] },
		...plugins.map(({ root: plugin, files, packages }) => ({
			path: toPosix(relative(root, plugin)),
			files,
			packages,
		})),
	]);
	const bytes = new Map<string, Uint8Array>();
	await layOutPlugin({ root, ...merged }, directory, async ({ from, to }) => {
		bytes.set(to, await copyReadOnly(from, to));
	});
	await settleAll(
		directoriesOf(merged)
			.values()
			.map(async path => {
				await chmod(join(directory, path), 0o555);
			}),
	);

	return plugins.map(plugin => readCopy(plugin, root, directory, bytes));
}

/**
 * The plugin in the copy of its source, which is at `to` instead of `from`. Its bytes are those that
 * the copy wrote, which `bytes` holds by the path of each file of the copy.
 */
function readCopy<Loaded extends LoadedPlugin>(
	plugin: Loaded,
	from: string,
	to: string,
	bytes: ReadonlyMap<string, Uint8Array>,
) {
	const copy = toPosix(relative(from, plugin.root));
	const root = join(to, copy);
	const { listing } = plugin;
	const copied =
		typeof listing === 'undefined'
			? { ...plugin, root }
			: { ...plugin, root, listing: { ...listing, root: to } };
	// A plugin at the root of its marketplace has the copy itself as its root. The name of its
	// directory comes from the source.
	const contents = pluginFilesOf(copied, basename(plugin.root), bytes);
	return { ...copied, copy, contents } satisfies PluginCopy;
}

/** The listed files of a plugin with their bytes, sorted by path. The `scope` of a harness takes them in this form. */
function pluginFilesOf(
	{ name, root, files, listing }: LoadedPlugin,
	directory: string,
	bytes: ReadonlyMap<string, Uint8Array>,
) {
	const contents = files.toSorted(compareCodeUnits).map(file => {
		const content = bytes.get(join(root, file));
		if (typeof content === 'undefined') {
			throw new TypeError(`The copy of \`${name}\` has no \`${file}\`.`);
		}
		return [file, content] as const;
	});
	const plugin = { name, directory, files: new Map(contents) } satisfies PluginFiles;
	return typeof listing === 'undefined'
		? plugin
		: ({ ...plugin, entry: listing.entry } satisfies PluginFiles);
}

/**
 * A hard link would pass on an edit in place. The bytes are therefore written anew. Returns them.
 * Nothing reads the copy again.
 */
async function copyReadOnly(from: string, to: string) {
	const [content, { mode }] = await Promise.all([readFile(from), stat(from)]);
	await writeFile(to, content);
	// oxlint-disable-next-line no-bitwise -- clears the write permissions and keeps the others
	await chmod(to, mode & 0o555);
	return content;
}
