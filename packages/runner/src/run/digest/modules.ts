import { registerHooks, type ModuleHooks, type ModuleSource } from 'node:module';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ancestorsOf, isAtOrBelow, toPosix } from '@ascendo/adapter/paths';
import { ascending } from 'd3-array';

import { hashFile } from './hash.ts';

/** A resolved import. */
export interface Import {
	readonly specifier: string;
	/** The URL of the module that imports; absent for an entry point. */
	readonly importer?: string | undefined;
	/** The URL of the imported module. */
	readonly imported: string;
}

class Source {
	hash?: string;
	target?: string;
	readonly imports = new Map<string, string>();
}

/**
 * The imports between the modules of a suite and of the project code that they reach. Each module
 * is keyed by its POSIX path relative to the suite. Ascendo, the files below `node_modules`, and the
 * built-ins are not part of it, so that a change there needs `--refresh all`.
 */
export class ModuleGraph {
	readonly #suite: string;
	readonly #sources = new Map<string, Source>();
	readonly #directories = new Map<string, string[]>();
	readonly #external = new Map<string, readonly string[]>();

	constructor(suite: string) {
		this.#suite = suite;
	}

	/** Hash the source that discovery used before another edit can replace it. */
	loaded(url: string, source: ModuleSource) {
		const path = this.#pathOf(url);
		if (typeof path === 'undefined') return;

		let bytes: Uint8Array;
		if (typeof source === 'string') {
			bytes = Buffer.from(source);
		} else if (ArrayBuffer.isView(source)) {
			bytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
		} else {
			bytes = new Uint8Array(source);
		}

		const entry = this.#source(path);
		entry.hash = hashFile(bytes);
	}

	record(resolution: Import) {
		const { specifier, importer, imported } = resolution;
		// A linked package of Ascendo is outside `node_modules`.
		if (specifier.startsWith('@ascendo/')) return;

		const to = this.#pathOf(imported);
		if (typeof to === 'undefined') return;

		// Discovery imports a file URL. A link can resolve outside the directory being hashed.
		const entry = this.#pathOf(specifier);
		if (typeof entry !== 'undefined' && entry !== to) this.#record(entry, to);

		const from = this.#pathOf(importer);
		if (typeof from !== 'undefined') this.#record(from, to, resolution);
	}

	/** Tuple positions distinguish linked entries from imports between module URLs. */
	#record(from: string, to: string, resolution?: Import) {
		const source = this.#source(from);
		let edge:
			| [entry: string, request: string, target: string]
			| [
					importer: string,
					suffix: string,
					request: string,
					target: string,
					targetSuffix: string,
			  ];
		if (typeof resolution === 'undefined') {
			source.target = to;
			edge = [from, from, to];
		} else {
			const { specifier, importer, imported } = resolution;
			// A subpath can resolve differently without changing the set of files.
			const request = specifier.startsWith('file:') || isAbsolute(specifier) ? to : specifier;
			edge = [from, suffixOf(importer), request, to, suffixOf(imported)];
		}
		source.imports.set(JSON.stringify(edge), to);
	}

	#pathOf(url: string | undefined) {
		if (typeof url === 'undefined' || !url.startsWith('file:')) return;

		const path = toPosix(relative(this.#suite, fileURLToPath(url)));
		if (!path.split('/').includes('node_modules')) return path;
	}

	#source(path: string) {
		this.#external.clear();
		return this.#sources.getOrInsertComputed(path, () => {
			for (const directory of ancestorsOf(path)) {
				const files = this.#directories.getOrInsertComputed(directory, () => []);
				files.push(path);
			}
			return new Source();
		});
	}

	/** A Pin reuses the external files of a digest across every Case with the same root. */
	importsBeyond(directory: string, path: string) {
		const known = this.#external.get(join(directory, path));
		if (typeof known !== 'undefined') return known;

		const { external } = this.dependencies(directory, [path]);
		return external;
	}

	/**
	 * Every reachable import resolution and the files outside the roots that it reaches.
	 * Only those external files need to be added to the directory digest.
	 */
	dependencies(directory: string, paths: readonly string[]) {
		const base = relative(this.#suite, directory);
		const roots = paths.map(path => toPosix(join(base, path)));
		const reached = new Set<string>();
		for (const root of roots) {
			if (this.#sources.has(root)) reached.add(root);

			const files = this.#directories.get(root);
			if (typeof files === 'undefined') continue;
			for (const file of files) reached.add(file);
		}

		const resolutions = this.trace(reached);
		const loaded = new Map<string, string>();
		for (const file of reached) {
			const source = this.#sources.get(file);
			const target = source?.target;
			const resolved = typeof target === 'undefined' ? source : this.#sources.get(target);
			const hash = resolved?.hash;
			if (typeof hash !== 'undefined') loaded.set(join(this.#suite, file), hash);
		}

		const external = reached
			.values()
			.filter(file => !roots.some(root => isAtOrBelow(root, file)))
			.map(file => join(this.#suite, file))
			.toArray()
			.sort(ascending);

		if (paths.length === 1) {
			const { value: path } = paths.values().next();
			if (typeof path !== 'undefined') this.#external.set(join(directory, path), external);
		}

		return { external, loaded, resolutions };
	}

	/** Expand Suite-relative roots in place. Keep edges into the Chain Key without tracing it again. */
	trace(reached: Set<string>, covered?: ReadonlySet<string>) {
		const resolutions = new Set<string>();
		for (const file of reached) {
			const source = this.#sources.get(file);
			if (typeof source === 'undefined') continue;
			for (const [edge, imported] of source.imports) {
				resolutions.add(edge);
				if (typeof covered === 'undefined' || !covered.has(imported)) reached.add(imported);
			}
		}
		return resolutions.values().toArray().sort(ascending);
	}
}

// Node distinguishes module URLs even when they refer to the same file.
function suffixOf(url: string | undefined) {
	if (typeof url === 'undefined' || (!url.includes('?') && !url.includes('#'))) return '';

	const { search, hash } = new URL(url);
	return search + hash;
}

/**
 * Records each import of the suite until disposal. Node keeps a loaded module. The graph thus holds
 * only the imports of modules that load while the recorder lives.
 */
export class ImportRecorder implements Disposable {
	readonly graph: ModuleGraph;
	readonly #hooks: ModuleHooks;

	constructor(suite: string) {
		const graph = new ModuleGraph(suite);
		this.graph = graph;

		this.#hooks = registerHooks({
			load(url, context, next) {
				const loaded = next(url, context);
				const { source } = loaded;
				// oxlint-disable-next-line typescript/no-unnecessary-condition -- Node returns null for built-ins despite the hook types.
				if (source !== null && typeof source !== 'undefined') graph.loaded(url, source);
				return loaded;
			},
			resolve(specifier, context, next) {
				const resolved = next(specifier, context);
				graph.record({
					specifier,
					importer: context.parentURL,
					imported: resolved.url,
				});
				return resolved;
			},
		});
	}

	[Symbol.dispose]() {
		this.#hooks.deregister();
	}
}
