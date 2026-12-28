import { realpath } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { toPosix } from '@ascendo/adapter/paths';
import { once } from '@ascendo/adapter/settle';
import type { LoadedPlugin } from '@ascendo/core/harness';
import { ascending } from 'd3-array';

import { loadedPlugins } from '#plugins/index.ts';

/** The files that a Case definition covers by an import and that belong to a Plugin. An edit of one changes both. */
export class SharedFiles {
	readonly #realRoot;
	readonly #plugins: ReadonlyMap<string, LoadedPlugin>;
	/** The module loader resolves links. Relative paths also agree on the spelling of a drive. */
	readonly #files = new Memo(async ({ root, files }: Pick<LoadedPlugin, 'root' | 'files'>) => {
		const [project, plugin] = await Promise.all([this.#realRoot(), realpath(root)]);
		return new Set(
			files.values().map(file => toPosix(relative(project, resolve(plugin, file)))),
		);
	});

	constructor(root: string, plugins: Iterable<LoadedPlugin>) {
		this.#realRoot = once(async () => await realpath(root));
		this.#plugins = new Map(Iterator.from(plugins).map(plugin => [plugin.name, plugin]));
	}

	/** The `external` files of a definition that a Plugin of the `set` has, relative to the project root. */
	async of(external: readonly string[], set: readonly string[]) {
		if (external.length === 0) return [];

		const [root, ...owned] = await Promise.all([
			this.#realRoot(),
			...loadedPlugins(this.#plugins, 'plugin', set).map(
				async plugin => await this.#files.get(plugin),
			),
		]);
		const shared = new Set(
			external
				.values()
				.map(file => toPosix(relative(root, file)))
				.filter(file => owned.some(own => own.has(file))),
		);
		return shared.values().toArray().sort(ascending);
	}
}
