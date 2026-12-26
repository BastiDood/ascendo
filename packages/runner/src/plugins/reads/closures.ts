import { isInert } from '@ascendo/adapter/plugin';
import type { PluginReads } from '@ascendo/core';
import ignore from 'ignore';

import { DeclaredReadsError } from './error.ts';

/** Each declared program with every file that running it can read, itself included. */
export type Closures = ReadonlyMap<string, ReadonlySet<string>>;

interface DeclaringPlugin {
	readonly name: string;
	readonly paths: readonly string[];
	/** The files that hold code besides their own text, such as a skill with hooks. */
	readonly holders: ReadonlySet<string>;
}

/**
 * Resolves the declaration of one plugin against its listed files. A program can run another one. Its
 * reads therefore include those of each declared program that it reaches.
 */
export function closuresOf(
	{ name: plugin, paths, holders }: DeclaringPlugin,
	declared: PluginReads,
) {
	const listed = new Set(paths);
	const own = new Map(
		Object.entries(declared).map(([program, patterns]) => {
			if (!listed.has(program)) {
				throw new DeclaredReadsError(
					plugin,
					`The plugin has no file \`${program}\`. Name a program by its exact path from the plugin root.`,
				);
			}
			if (!isInert(program) || holders.has(program)) {
				return [program, patterns.flatMap(pattern => matchesOf(pattern))] as const;
			}
			throw new DeclaredReadsError(
				plugin,
				`\`${program}\` runs nothing on its own. A Markdown file is text.`,
			);
		}),
	);
	return new Map(own.keys().map(program => [program, closureOf(program)])) satisfies Closures;

	/** A set yields the members that it gains during iteration. A cycle therefore ends where it began. */
	function closureOf(program: string) {
		const reached = new Set([program]);
		for (const path of reached) {
			const files = own.get(path);
			if (typeof files === 'undefined') continue;
			for (const file of files) reached.add(file);
		}
		return reached;
	}

	/** Every listed file that the pattern matches. A pattern that matches no file is a mistake. */
	function matchesOf(pattern: string) {
		// Git folds the case of a path on some systems only. Clones would thus disagree.
		const matcher = ignore({ ignoreCase: false }).add(pattern);
		const matched = paths.filter(path => matcher.ignores(path));
		if (matched.length > 0) return matched;
		throw new DeclaredReadsError(plugin, `The pattern \`${pattern}\` matches no file.`);
	}
}
