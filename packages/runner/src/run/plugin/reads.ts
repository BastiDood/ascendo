import { isInert } from '@ascendo/adapter/plugin';
import { AscendoError, type ReadsEntry } from '@ascendo/core';
import ignore from 'ignore';

/**
 * Each file that a declaration selects with every file that running it can read, itself included.
 * Discovery resolves it once for each plugin. Nothing downstream checks it again.
 */
export type DeclaredReads = ReadonlyMap<string, ReadonlySet<string>>;

/** An entry of `dangerouslyDeclaredReads` that the plugin cannot satisfy. */
export class DeclaredReadsError extends AscendoError {
	override readonly name = 'DeclaredReadsError';
	readonly plugin: string;

	constructor(plugin: string, problem: string) {
		super(`\`dangerouslyDeclaredReads\` of plugin \`${plugin}\` in \`+config.ts\`: ${problem}`);
		this.plugin = plugin;
	}
}

/** An entry with its patterns matched against the listed files. */
interface Declaration {
	/** The position of the entry. A set of selectors is keyed by the positions of its entries. */
	readonly index: number;
	readonly selected: ReadonlySet<string>;
	/** The selected files and the files that they read. */
	readonly reached: ReadonlySet<string>;
}

/**
 * Resolves the entries of one plugin against its listed files. A script can run another script that
 * an entry selects. The reads of a script therefore include the reads of each entry that selects a
 * file that it reaches. The files whose walks visit the same entries share one set. Scripts that
 * read each other thus share one closure.
 */
export function declaredReadsOf(
	plugin: string,
	paths: readonly string[],
	entries: readonly ReadsEntry[],
) {
	const selectors = new Map<string, Declaration[]>();
	for (const [index, { files, reads }] of entries.entries()) {
		const selected = new Set(matchesOf(files, 'files'));
		const markdown = selected.values().find(path => isInert(path));
		if (typeof markdown !== 'undefined') {
			throw new DeclaredReadsError(
				plugin,
				`A \`files\` pattern selects \`${markdown}\`. A Markdown file is text and runs nothing.`,
			);
		}

		const reached = selected.union(new Set(matchesOf(reads, 'reads')));
		const declaration = { index, selected, reached } satisfies Declaration;
		for (const path of selected) {
			selectors.getOrInsertComputed(path, () => []).push(declaration);
		}
	}

	// Each set of selectors is walked once. Each set of visited declarations builds one closure.
	const walked = new Map<string, ReadonlySet<string>>();
	const closures = new Map<string, ReadonlySet<string>>();
	return new Map(
		selectors
			.entries()
			.map(([path, own]) => [
				path,
				walked.getOrInsertComputed(
					own.map(({ index }) => index).join(' '),
					closureOf.bind(null, own),
				),
			]),
	) satisfies DeclaredReads;

	/**
	 * Every file that the scripts of `start` can read. The walk visits each declaration once. A set
	 * yields the members that it gains during iteration. A cycle therefore ends where it began.
	 */
	function closureOf(start: readonly Declaration[]) {
		const visited = new Set(start);
		for (const { reached } of visited) {
			for (const path of reached) {
				const declarations = selectors.get(path);
				if (typeof declarations === 'undefined') continue;
				for (const other of declarations) visited.add(other);
			}
		}

		const key = visited
			.values()
			.map(({ index }) => index)
			.toArray()
			.sort((a, b) => a - b)
			.join(' ');
		return closures.getOrInsertComputed(
			key,
			() => new Set(visited.values().flatMap(({ reached }) => reached)),
		);
	}

	/** Every listed file that one of the patterns matches. A pattern that matches no file is a mistake that would narrow nothing. */
	function matchesOf(patterns: readonly string[], key: keyof ReadsEntry) {
		return patterns.flatMap(pattern => {
			// Git folds the case of a path on some systems only. Clones would thus disagree.
			const matcher = ignore({ ignoreCase: false }).add(pattern);
			const matched = paths.filter(path => matcher.ignores(path));
			if (matched.length > 0) return matched;
			throw new DeclaredReadsError(
				plugin,
				`The \`${key}\` pattern \`${pattern}\` matches no file.`,
			);
		});
	}
}
