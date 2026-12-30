import { isInert } from '@ascendo/adapter/plugin';

import { matchesOf } from '#plugins/patterns.ts';

import { DeclaredReadsError } from './error.ts';

/** The patterns of the files that each program can read. */
export type DeclaredReads = ReadonlyMap<string, readonly string[]>;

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
	declared: DeclaredReads,
) {
	const listed = new Set(paths);
	const own = new Map(
		declared.entries().map(([program, patterns]) => {
			if (!listed.has(program)) {
				throw new DeclaredReadsError(
					plugin,
					`Ascendo could not find \`${program}\`. Use the exact path relative to the plugin root.`,
				);
			}
			if (!isInert(program) || holders.has(program)) {
				return [program, patterns.flatMap(pattern => matchedBy(pattern))] as const;
			}
			throw new DeclaredReadsError(
				plugin,
				`\`${program}\` is a Markdown file with no executable code. Remove its entry.`,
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
	function matchedBy(pattern: string) {
		const matched = matchesOf(pattern, paths).toArray();
		if (matched.length > 0) return matched;
		throw new DeclaredReadsError(
			plugin,
			`The pattern \`${pattern}\` does not match any plugin files.`,
		);
	}
}
