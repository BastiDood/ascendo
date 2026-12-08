import { realpath } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { compareCodeUnits } from '#order.ts';
import { posixBelow, toPosix } from '#posix.ts';
import type { ModuleGraph } from '#run/digest/index.ts';
import type { Case } from '#run/discover/index.ts';
import type { Memo } from '#run/memo.ts';
import type { LoadedPlugin } from '#run/plugin/index.ts';

/** The plugins by name, the project, and its suite. */
export interface SharedSources {
	readonly root: string;
	readonly suite: string;
	readonly modules: ModuleGraph;
	readonly plugins: ReadonlyMap<string, LoadedPlugin>;
	/** The files of each plugin from `realFilesOf`. An invocation resolves each plugin once. */
	readonly files: Memo<LoadedPlugin, Promise<ReadonlySet<string>>>;
}

/**
 * The files that the definition of a case covers by an import and that belong to a plugin that the
 * case loads, relative to the project root. An edit of such a file changes both.
 */
export async function sharedFilesOf(
	{ root, suite, modules, plugins, files }: SharedSources,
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
			return typeof plugin === 'undefined' ? new Set<string>() : await files.get(plugin);
		}),
	);
	const shared = new Set(imports.filter(file => owned.some(own => own.has(file))));
	return Array.from(shared, file => toPosix(relative(root, file))).sort(compareCodeUnits);
}

function importsOf(modules: ModuleGraph, directory: string, path: string) {
	return modules.importsBeyond(directory, [path]).map(file => resolve(directory, file));
}

/** The module loader resolves links. The files thus take the real path of the plugin. */
export async function realFilesOf({ root, files }: LoadedPlugin) {
	const real = await realpath(root);
	return new Set(files.map(file => resolve(real, file)));
}
