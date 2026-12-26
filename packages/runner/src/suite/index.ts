import { join } from 'node:path';

import { artifactsDirectory } from '#artifacts.ts';
import { pathTrieOf } from '#mentions/index.ts';
import {
	copyPlugins,
	loadPlugins,
	scopeCopy,
	type LoadedSource,
	type Plugin,
} from '#plugins/index.ts';
import { excerptIndexOf } from '#run/conversation/send/capture/observe/index.ts';
import type { ObservedCopy } from '#run/invocation.ts';
import { ImportRecorder } from '#sources/index.ts';

import { discoverSuite, type DiscoveredPlugin } from './discover/index.ts';

/** Where an invocation finds the suite and the plugins. */
export interface SuiteSource {
	/** Project directory, which holds `.ascendo/`. */
	readonly root: string;
	readonly suite: string;
	/** A directory with `.claude-plugin/marketplace.json`, or one plugin. */
	readonly source: string;
}

/**
 * What `asc run` and `asc clean` compute before any session: the plugin source, the discovered
 * suite on the copies of its plugins in `directory`, and the digest of each fake server. Both thus
 * compute the same keys.
 */
export async function prepareSuite({ root, suite, source }: SuiteSource, directory: string) {
	const loaded = await loadPlugins({
		source,
		root,
		reserved: [suite, artifactsDirectory(root)],
	});
	// No harness ID has a plus sign, so that no directory of a harness has this name.
	const discovered = await discoverCopies(suite, loaded, join(directory, '+plugins'));
	return { ...discovered, loaded };
}

/** Every copy with its plugin scope for the harness, which discovery checked for every harness of the suite. */
export function harnessCopies(
	copies: ReadonlyMap<string, ReadonlyMap<string, ObservedCopy>>,
	harness: string,
) {
	return new Map(
		copies.entries().map(([name, byHarness]) => {
			const copy = byHarness.get(harness);
			if (typeof copy !== 'undefined') return [name, copy] as const;
			throw new TypeError(
				`Discovery gave plugin \`${name}\` no plugin scope for the harness \`${harness}\`.`,
			);
		}),
	);
}

/**
 * Copies the plugins and discovers the suite on the copies. The scopes and the digests read the
 * copy, so that an edit of the source during the invocation changes neither. Only this call holds
 * the bytes of the copies. Each copy is hashed once. The copies that it returns keep no bytes.
 */
async function discoverCopies(suite: string, loaded: LoadedSource<Plugin>, directory: string) {
	const copies = await copyPlugins(loaded, directory);
	const { plugins: scoped, ...discovered } = await discoverWithImports(suite, copies);
	const plugins = new Map(
		scoped.values().map(({ plugin: copy, scopes }) => {
			const { name, files } = copy;
			const trie = pathTrieOf(files);
			const byHarness = scopeCopy(copy, scopes)
				.entries()
				.map(([harness, scoped]) => {
					const index = excerptIndexOf(name, scoped.scope);
					return [harness, { ...scoped, trie, index } satisfies ObservedCopy] as const;
				});
			return [name, new Map(byHarness)] as const;
		}),
	);
	return { ...discovered, plugins };
}

/** Discovery loads every module of the suite, so that the recorder sees each of their imports. */
async function discoverWithImports<Copy extends DiscoveredPlugin>(
	suite: string,
	plugins: readonly Copy[],
) {
	using recorder = new ImportRecorder(suite);
	const { graph: modules } = recorder;
	const discovered = await discoverSuite(suite, plugins, modules);
	return { ...discovered, modules };
}
