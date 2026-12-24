import { dirname, resolve } from 'node:path';

import { posixBelow } from '@ascendo/adapter/paths';
import type { WorkspaceChange } from '@ascendo/core';

interface StartListing {
	readonly directory: string;
	readonly files: readonly string[];
	readonly directories: readonly string[];
}

/** A deletion hides the start file. A write selects the stored copy instead. */
export function planWorkspace(
	workspace: string,
	start: StartListing | undefined,
	changes: Iterable<WorkspaceChange>,
) {
	const files = new Map<string, string>();
	const directories = new Set<string>();
	const deleted = new Set<string>();
	for (const { path, status } of changes) {
		// Another machine can have written the entry.
		if (path.length === 0 || posixBelow(workspace, resolve(workspace, path)) !== path) {
			throw new TypeError(`The stored change \`${path}\` is outside the workspace.`);
		}

		if (status === 'deleted') {
			deleted.add(path);
			continue;
		}

		files.set(path, workspace);
		const parent = dirname(path);
		if (parent !== '.') directories.add(parent);
	}

	if (typeof start !== 'undefined') {
		const { directories: startDirectories, files: startFiles } = start;
		for (const path of startDirectories) {
			if (!replaced(path, files)) directories.add(path);
		}

		for (const path of startFiles) {
			if (!deleted.has(path) && !files.has(path)) files.set(path, start.directory);
		}
	}

	return { files, directories };
}

/** A file can replace an entire directory, including its empty descendants. */
function replaced(path: string, files: ReadonlyMap<string, string>) {
	for (let part = path; part !== '.'; part = dirname(part)) {
		if (files.has(part)) return true;
	}
	return false;
}
