import { mkdir, mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { posixBelow } from '@ascendo/adapter/paths';
import { AscendoError } from '@ascendo/core';

import { removeTree } from './files.ts';

export class TemporaryDirectory {
	readonly path: string;

	private constructor(path: string) {
		this.path = path;
	}

	static async create(root: string) {
		const [project, parent] = await Promise.all([realpath(root), realpath(tmpdir())]);
		checkTempParent(project, parent);
		const path = await mkdtemp(join(parent, 'ascendo-'));
		return new TemporaryDirectory(path);
	}

	/** Votes share the home of an Attempt. Each Vote owns its directory until disposal. */
	static async forVote(parent: string) {
		const path = await mkdtemp(join(parent, 'vote-'));
		return new TemporaryDirectory(path);
	}

	/** An empty directory at `path`, which replaces whatever an earlier owner left there. */
	static async at(path: string) {
		await removeTree(path);
		await mkdir(path, { recursive: true });
		return new TemporaryDirectory(path);
	}

	async [Symbol.asyncDispose]() {
		await removeTree(this.path);
	}
}

/** Both paths must be canonical so a link cannot hide a project directory. */
export function checkTempParent(project: string, parent: string) {
	if (typeof posixBelow(project, parent) !== 'undefined') {
		throw new AscendoError(
			`The temporary directory \`${parent}\` is inside the project. Set \`TEMP\` on Windows or \`TMPDIR\` elsewhere to a directory outside the project.`,
		);
	}
}
