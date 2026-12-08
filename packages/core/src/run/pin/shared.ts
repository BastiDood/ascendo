import { realpath } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { compareCodeUnits } from '#order.ts';
import { posixBelow, toPosix } from '#posix.ts';
import type { ModuleGraph } from '#run/digest/index.ts';
import type { Case } from '#run/discover/index.ts';
import type { LoadedPlugin } from '#run/plugin/index.ts';

/** The plugins by name, the project, and its suite. */
export interface SharedSources {
	readonly root: string;
	readonly suite: string;
	readonly modules: ModuleGraph;
	readonly plugins: ReadonlyMap<string, LoadedPlugin>;
}

/**
 * The files that the definition of a case covers by an import and that belong to a plugin that the
 * case loads, relative to the project root. An edit of such a file changes both.
 */
export async function sharedFilesOf(
	{ root, suite, modules, plugins }: SharedSources,
	{ directory, continues, plugins: loaded, world }: Case,
) {
	const start = continues?.conversation.directory ?? directory;
	const imports = [
		...world.flatMap(({ server: { id } }) => importsOf(modules, suite, `+servers/${id}`)),
		...importsOf(modules, start, '+world.ts'),
		...importsOf(modules, directory, '+graders'),
	];
	// A suite without project imports, the common case, reads no directory.
	if (imports.every(file => typeof posixBelow(suite, file) !== 'undefined')) return [];

	const owned = await Promise.all(
		loaded.map(async name => {
			const plugin = plugins.get(name);
			return typeof plugin === 'undefined' ? [] : await filesOf(plugin);
		}),
	);
	const files = new Set(owned.flat());
	const shared = new Set(imports.filter(file => files.has(file)));
	return Array.from(shared, file => toPosix(relative(root, file))).sort(compareCodeUnits);
}

function importsOf(modules: ModuleGraph, directory: string, path: string) {
	return modules.importsBeyond(directory, [path]).map(file => resolve(directory, file));
}

/** The module loader resolves links, so the files take the real path of the plugin. */
async function filesOf({ root, files }: LoadedPlugin) {
	const real = await realpath(root);
	return files.map(file => resolve(real, file));
}
