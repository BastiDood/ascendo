import { compareCodeUnits } from '@ascendo/adapter/order';

import { isPublic } from '#suite/names.ts';

export interface EntryFile {
	readonly path: string;
	/** The segment below the directory of the entry, such as `+prompt.md` or `+graders`. */
	readonly role: string;
	/** The rest of the path below the role, such as the file name of a grader. */
	readonly name?: string;
}

export interface GroupedFile extends EntryFile {
	readonly id: string;
}

/**
 * Groups POSIX paths relative to the suite by the entry that `entryOf` reads from each path. A path
 * that `entryOf` reads no entry from belongs to no entry. An ID with a private segment is private.
 */
export function groupEntries(
	paths: readonly string[],
	entryOf: (path: string) => GroupedFile | undefined,
) {
	const files = paths
		.values()
		.map(path => entryOf(path))
		.filter(file => typeof file !== 'undefined');
	return Map.groupBy(files, ({ id }) => id)
		.entries()
		.filter(([id]) => id.split('/').every(segment => isPublic(segment)))
		.toArray()
		.sort(([a], [b]) => compareCodeUnits(a, b));
}
