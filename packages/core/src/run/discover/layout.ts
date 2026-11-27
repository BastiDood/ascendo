import type { Writable } from 'type-fest';

import { compareCodeUnits } from '#order.ts';
import { isPublic } from '#suite/names.ts';

export interface EntryFile {
	readonly path: string;
	/** The segment below `<kind>/<id>/`, such as `+prompt.md` or `+graders`. */
	readonly role: string;
	/** The rest of the path below the role, such as the file name of a grader. */
	readonly name?: string;
}

interface GroupedFile extends EntryFile {
	readonly id: string;
}

const ENTRY_FILE = /^[^\/]+\/(?<id>[^\/]+)\/(?<role>[^\/]+)(?:\/(?<name>.+))?$/v;

/**
 * The paths must be POSIX and relative to the suite, because the ID of a case or a conversation is
 * the second segment. A path outside `<kind>/<id>/<role>` belongs to no entry.
 */
export function groupEntries(paths: readonly string[]) {
	const files = paths.flatMap(path => entryFileOf(path));
	return Map.groupBy(files, ({ id }) => id)
		.entries()
		.filter(([id]) => isPublic(id))
		.toArray()
		.sort(([a], [b]) => compareCodeUnits(a, b));
}

function entryFileOf(path: string) {
	const match = ENTRY_FILE.exec(path);
	const groups = match?.groups;
	const id = groups?.id;
	const role = groups?.role;
	if (typeof id === 'undefined' || typeof role === 'undefined') return [];

	const file: Writable<GroupedFile> = { id, path, role };
	const name = groups?.name;
	if (typeof name !== 'undefined') file.name = name;
	return [file];
}
