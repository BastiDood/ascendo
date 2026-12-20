import { posix } from 'node:path';

import { AscendoError } from '@ascendo/core';

/** A glob that selects nothing is a typo, which must not look like a run without cases. */
export class UnmatchedGlobError extends AscendoError {
	override readonly name = 'UnmatchedGlobError';
	readonly glob: string;

	constructor(glob: string) {
		super(`No case matches \`${glob}\`.`);
		this.glob = glob;
	}
}

interface Identified {
	readonly id: string;
}

/**
 * The cases whose ID, or one of whose groups, matches a glob. They come in the order of `cases`.
 * Without a glob, every case.
 */
export function selectCases<Case extends Identified>(
	cases: readonly Case[],
	globs: readonly string[],
) {
	if (globs.length === 0) return cases;

	const unmatched = globs.find(glob => !cases.some(({ id }) => isWithin(id, glob)));
	if (typeof unmatched !== 'undefined') throw new UnmatchedGlobError(unmatched);

	return cases.filter(({ id }) => globs.some(glob => isWithin(id, glob)));
}

/** Whether `glob` matches the case `id` or a group that holds it. */
function isWithin(id: string, glob: string) {
	return prefixesOf(id).some(prefix => posix.matchesGlob(prefix, glob));
}

/** `a`, `a/b`, and `a/b/c` for the ID `a/b/c`: the groups that hold it, then the ID itself. */
function prefixesOf(id: string) {
	const segments = id.split('/');
	return segments.map((_, index) => segments.slice(0, index + 1).join('/'));
}
