import ignore from 'ignore';

/** The paths that a pattern in the syntax of `.gitignore` matches. */
export function matchesOf(pattern: string, paths: Iterable<string>) {
	// Git folds the case of a path on some systems only. Clones would thus disagree.
	const matcher = ignore({ ignoreCase: false }).add(pattern);
	return Iterator.from(paths).filter(path => matcher.ignores(path));
}
