import type { Writable } from 'type-fest';

import { compareCodeUnits } from '#order.ts';
import { isPublic } from '#suite/names.ts';

export interface EntryFile {
	readonly path: string;
	/** The segment below the directory of the entry, such as `+prompt.md` or `+graders`. */
	readonly role: string;
	/** The rest of the path below the role, such as the file name of a grader. */
	readonly name?: string;
}

interface GroupedFile extends EntryFile {
	readonly id: string;
}

/**
 * Groups POSIX paths relative to the suite by the `id`, `role`, and `name` groups of `pattern`. A
 * path that `pattern` does not match belongs to no entry. An ID with a private segment is private.
 */
export function groupEntries(paths: readonly string[], pattern: RegExp) {
	const files = paths.flatMap(path => entryFileOf(path, pattern));
	return Map.groupBy(files, ({ id }) => id)
		.entries()
		.filter(([id]) => id.split('/').every(segment => isPublic(segment)))
		.toArray()
		.sort(([a], [b]) => compareCodeUnits(a, b));
}

function entryFileOf(path: string, pattern: RegExp) {
	const match = pattern.exec(path);
	if (match === null) return [];

	const id = match.groups?.id;
	const role = match.groups?.role;
	if (typeof id === 'undefined' || typeof role === 'undefined') {
		throw new TypeError(`${pattern.source} captured no ID or no role in ${path}.`);
	}

	const file: Writable<GroupedFile> = { id, path, role };
	const name = match.groups?.name;
	if (typeof name !== 'undefined') file.name = name;
	return [file];
}
