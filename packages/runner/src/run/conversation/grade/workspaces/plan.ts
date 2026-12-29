import { constants, copyFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

import { posixBelow, toPosix } from '@ascendo/adapter/paths';
import type { WorkspaceChange } from '@ascendo/core';

import { forEachInPool } from '#pool/index.ts';

// The two flags are disjoint. A case collision on the host must never overwrite another file.
const COPY_MODE = constants.COPYFILE_FICLONE + constants.COPYFILE_EXCL;

class InvalidStoredChangeError extends TypeError {
	override readonly name = 'InvalidStoredChangeError';
	readonly path: string;

	constructor(path: string) {
		super(`The stored change \`${path}\` is outside the workspace.`);
		this.path = path;
	}
}

/** Where each file of a Workspace is. No directory needs to hold all of them. */
export class WorkspacePlan {
	static readonly EMPTY = new WorkspacePlan(new Map<string, string>(), new Set<string>());

	/** The directory that has each file by the path of the file. */
	readonly files: ReadonlyMap<string, string>;
	readonly directories: ReadonlySet<string>;

	constructor(files: ReadonlyMap<string, string>, directories: ReadonlySet<string>) {
		this.files = files;
		this.directories = directories;
	}

	/** The plan of a directory that already holds every file. A link is no file. */
	static async read(directory: string) {
		const entries = await readdir(directory, { recursive: true, withFileTypes: true });
		const files = new Map<string, string>();
		const directories = new Set<string>();
		for (const entry of entries) {
			const path = toPosix(relative(directory, join(entry.parentPath, entry.name)));

			if (entry.isDirectory()) directories.add(path);
			else if (entry.isFile()) files.set(path, directory);
		}
		return new WorkspacePlan(files, directories);
	}

	/** The plan after the changes of one Session. `workspace` has the files that it wrote. */
	after(workspace: string, changes: Iterable<WorkspaceChange>) {
		const files = new Map<string, string>();
		const directories = new Set<string>();
		const deleted = new Set<string>();
		for (const { path, status } of changes) {
			// Another machine can have written the entry.
			if (path.length === 0 || posixBelow(workspace, resolve(workspace, path)) !== path) {
				throw new InvalidStoredChangeError(path);
			}

			if (status === 'deleted') {
				deleted.add(path);
				continue;
			}

			files.set(path, workspace);
			const parent = dirname(path);
			if (parent !== '.') directories.add(parent);
		}

		for (const path of this.directories) {
			if (!replaced(path, files)) directories.add(path);
		}

		for (const [path, source] of this.files) {
			if (!deleted.has(path) && !files.has(path)) files.set(path, source);
		}
		return new WorkspacePlan(files, directories);
	}

	async copyTo(target: string) {
		await mkdir(target, { recursive: true });
		await forEachInPool(this.directories, async path => {
			await mkdir(join(target, path), { recursive: true });
		});
		await forEachInPool(this.files, async ([path, source]) => {
			await copyFile(join(source, path), join(target, path), COPY_MODE);
		});
	}
}

/** A file can replace an entire directory, including its empty descendants. */
function replaced(path: string, files: ReadonlyMap<string, string>) {
	for (let part = path; part !== '.'; part = dirname(part)) {
		if (files.has(part)) return true;
	}
	return false;
}
