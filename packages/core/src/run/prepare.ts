import { join } from 'node:path';

import type { PluginScope } from '#adapter/harness.ts';
import { artifactsDirectory } from '#artifacts.ts';

import { digestValue, digestWithImports, ImportRecorder } from './digest/index.ts';
import { discoverSuite, type DiscoveredPlugin } from './discover/index.ts';
import type { DigestedServer, ObservedCopy } from './invocation.ts';
import { Memo } from './memo.ts';
import { excerptIndexOf } from './observe/index.ts';
import { pathTrieOf } from './observe/mention.ts';
import {
	copyPlugins,
	loadPlugins,
	scopeCopy,
	type LoadedSource,
	type Plugin,
} from './plugin/index.ts';
import { listTools, type Server } from './servers/index.ts';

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
	const { servers, modules, ...discovered } = await discoverCopies(
		suite,
		loaded,
		join(directory, '+plugins'),
	);
	const listings = new Memo(({ tools }: Server) => listTools(tools));
	const digested = await Promise.all(
		servers.values().map(async server => {
			const sources = await digestWithImports(modules, suite, [`+servers/${server.id}`]);
			// A directory digest alone cannot distinguish two orders of the same catalog.
			const catalog = JSON.stringify(listings.get(server));
			const digest = digestValue({ catalog, sources });
			return [server.id, { server, digest } satisfies DigestedServer] as const;
		}),
	);
	return { ...discovered, loaded, modules, listings, servers: new Map(digested) };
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
				`Discovery gave plugin ${name} no plugin scope for the harness ${harness}.`,
			);
		}),
	);
}

/** The plugin scope of a copy for one harness. */
type HarnessScope = readonly [harness: string, scope: PluginScope];

/**
 * Copies the plugins and discovers the suite on the copies. The scopes and the digests read the
 * copy, so that an edit of the source during the invocation changes neither. Only this call holds
 * the bytes of the copies. Each copy is hashed once. The copies that it returns keep no bytes.
 */
async function discoverCopies(suite: string, loaded: LoadedSource<Plugin>, directory: string) {
	const copies = await copyPlugins(loaded, directory);
	const { scopes, reads, ...discovered } = await discoverWithImports(suite, copies);
	const plugins = new Map(
		copies.values().map(copy => {
			const { name, files } = copy;
			const own = scopes.entries().reduce<HarnessScope[]>((found, [harness, byName]) => {
				const scope = byName.get(name);
				if (typeof scope !== 'undefined') found.push([harness, scope]);
				return found;
			}, []);
			const declared = reads.get(name);
			if (typeof declared === 'undefined') {
				throw new TypeError(
					`Discovery resolved no dangerouslyDeclaredReads of plugin ${name}.`,
				);
			}

			const trie = pathTrieOf(files);
			const byHarness = scopeCopy(copy, own, declared)
				.entries()
				.map(([harness, scoped]) => {
					const index = excerptIndexOf(name, scoped.scope, declared);
					return [harness, { ...scoped, trie, index } satisfies ObservedCopy] as const;
				});
			return [name, new Map(byHarness)] as const;
		}),
	);
	return { ...discovered, plugins };
}

/** Discovery loads every module of the suite, so that the recorder sees each of their imports. */
async function discoverWithImports(suite: string, plugins: readonly DiscoveredPlugin[]) {
	using recorder = new ImportRecorder(suite);
	const discovered = await discoverSuite(suite, plugins);

	return { ...discovered, modules: recorder.graph };
}
