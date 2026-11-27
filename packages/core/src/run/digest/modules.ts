import { registerHooks, type ModuleHooks } from 'node:module';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compareCodeUnits } from '#order.ts';
import { toPosix } from '#posix.ts';

/**
 * The imports between the modules of a suite, by POSIX path relative to the suite. Ascendo, packages,
 * and project code outside the suite are not part of it, so that a change there needs `--force`.
 */
export class ModuleGraph {
	readonly #suite: string;
	readonly #imports = new Map<string, Set<string>>();

	constructor(suite: string) {
		this.#suite = suite;
	}

	/** Takes the URLs of a resolved import; an import from or to a module outside the suite is dropped. */
	record(importer: string | undefined, imported: string) {
		const from = this.#pathOf(importer);
		const to = this.#pathOf(imported);
		if (typeof from === 'undefined' || typeof to === 'undefined') return;

		const known = this.#imports.get(from);
		if (typeof known === 'undefined') {
			this.#imports.set(from, new Set([to]));
			return;
		}
		known.add(to);
	}

	/**
	 * The suite modules that the modules at `paths` below `directory` import, directly or not, apart
	 * from those at `paths`, as POSIX paths relative to `directory`.
	 */
	importsBeyond(directory: string, paths: readonly string[]) {
		const base = relative(this.#suite, directory);
		const roots = paths.map(path => toPosix(join(base, path)));

		const reached = new Set<string>();
		const pending = this.#imports
			.keys()
			.filter(file => isWithin(file, roots))
			.toArray();
		for (let file = pending.pop(); typeof file !== 'undefined'; file = pending.pop()) {
			// A module that records no import imports nothing from the suite.
			for (const imported of this.#imports.get(file) ?? []) {
				if (reached.has(imported)) continue;
				reached.add(imported);
				pending.push(imported);
			}
		}

		return reached
			.values()
			.filter(file => !isWithin(file, roots))
			.map(file => toPosix(relative(directory, join(this.#suite, file))))
			.toArray()
			.toSorted(compareCodeUnits);
	}

	#pathOf(url: string | undefined) {
		if (typeof url === 'undefined' || !url.startsWith('file:')) return;

		const path = relative(this.#suite, fileURLToPath(url));
		// Another drive on Windows gives an absolute path.
		if (isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`)) return;

		return toPosix(path);
	}
}

/**
 * Records each import of the suite until disposal. Node keeps a loaded module, so the graph holds only
 * the imports of modules that load while the recorder lives.
 */
export class ImportRecorder implements Disposable {
	readonly graph: ModuleGraph;
	readonly #hooks: ModuleHooks;

	constructor(suite: string) {
		const graph = new ModuleGraph(suite);
		this.graph = graph;
		this.#hooks = registerHooks({
			resolve(specifier, context, next) {
				const resolved = next(specifier, context);
				graph.record(context.parentURL, resolved.url);
				return resolved;
			},
		});
	}

	[Symbol.dispose]() {
		this.#hooks.deregister();
	}
}

function isWithin(file: string, roots: readonly string[]) {
	return roots.some(root => file === root || file.startsWith(`${root}/`));
}
