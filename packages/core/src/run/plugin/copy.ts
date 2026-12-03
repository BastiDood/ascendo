import { chmod, constants, copyFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { digestPaths } from '#run/digest/index.ts';
import { settleAll } from '#run/settle.ts';

import { directoriesOf, layOutPlugin, type LoadedPlugin, type Placement } from './layout.ts';

/** A read-only copy of a plugin. */
export interface PluginCopy extends LoadedPlugin {
	/** The digest of the files of the copy, which the session keys cover. */
	readonly digest: string;
}

/**
 * One read-only copy of each plugin, which every session of the invocation loads. An edit of a
 * plugin during the invocation thus changes no session and no key. `directory` is in the directory
 * of the invocation, so that a harness can hard-link the files.
 */
export async function copyPlugins(sources: readonly LoadedPlugin[], directory: string) {
	return await settleAll(
		// Claude Code names a plugin without a Claude manifest by its directory.
		sources.map(
			async (source, index) =>
				await copyPlugin(source, join(directory, String(index), basename(source.root))),
		),
	);
}

async function copyPlugin(source: LoadedPlugin, root: string) {
	const { name, files, packages } = source;
	await layOutPlugin(source, root, copyReadOnly);

	await settleAll(
		Array.from(directoriesOf(source), async path => {
			await chmod(join(root, path), 0o555);
		}),
	);

	const digest = await digestPaths(root, files);
	return { name, root, files, packages, digest } satisfies PluginCopy;
}

/** A hard link would pass on an edit in place, so the bytes are copied, or cloned where the volume can. */
async function copyReadOnly({ from, to }: Placement) {
	await copyFile(from, to, constants.COPYFILE_FICLONE);
	const { mode } = await stat(to);
	// oxlint-disable-next-line no-bitwise -- clears the write permissions and keeps the others
	await chmod(to, mode & 0o555);
}
