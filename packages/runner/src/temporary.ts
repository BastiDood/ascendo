import { hash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, realpath, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';

import { posixBelow } from '@ascendo/adapter/paths';
import { AscendoError } from '@ascendo/core';

import { ifExists, removeTree } from './files/index.ts';
import { tryLock } from './lock/index.ts';

const LOCKS = '+locks';
const LOCK = '+lock';
/** The other users of a shared temp folder have directories of their own. */
const NAMESPACE = typeof process.getuid === 'function' ? `ascendo-${process.getuid()}` : 'ascendo';
const NAME_LENGTH = 12;
/** The write permissions of the group and of everyone else. */
const WRITABLE_BY_OTHERS = 0o022;

export class TemporaryDirectory {
	readonly path: string;

	/** A lock in the directory itself, which tells `sweep` that it is in use. */
	readonly #lock: Disposable | undefined;

	private constructor(path: string, lock?: Disposable) {
		this.path = path;
		this.#lock = lock;
	}

	/**
	 * The directory of the project, which has the same path in every invocation. A stored history
	 * names files in it. Another invocation of the project can hold it. This one then gets a new
	 * directory and starts stored conversations over.
	 */
	static async forProject(root: string, resources: AsyncDisposableStack) {
		const { project, parent } = await resolveParent(root);
		const name = hash('sha256', project).slice(0, NAME_LENGTH);
		const path = join(parent, name);
		const locks = join(parent, LOCKS);
		await mkdir(locks, { recursive: true });
		const lock = tryLock(join(locks, name), 'exclusive');
		if (typeof lock === 'undefined') return await TemporaryDirectory.create(root);

		resources.use(lock);
		try {
			await removeTree(path);
			await mkdir(path, { mode: 0o700 });
		} catch (error) {
			if (!Error.isError(error) || !('code' in error)) throw error;
			return await TemporaryDirectory.create(root);
		}
		return new TemporaryDirectory(path);
	}

	static async create(root: string) {
		const { parent } = await resolveParent(root);
		const path = await mkdtemp(`${parent}${sep}`);
		return new TemporaryDirectory(path, tryLock(join(path, LOCK), 'exclusive'));
	}

	/** Deletes what crashed invocations of every project left. A directory in use has a held lock. */
	static async sweep(root: string) {
		const { parent } = await resolveParent(root);
		for (const name of await readdir(parent)) {
			if (name === LOCKS) continue;

			const path = join(parent, name);
			// oxlint-disable-next-line no-await-in-loop -- few directories
			if (await isAbandoned(path, name)) await removeTree(path);
		}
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
		// Windows cannot delete an open file.
		this.#lock?.[Symbol.dispose]();
		await removeTree(this.path);
	}
}

/** A directory without a lock can still be new. Its owner is about to create the lock. */
async function isAbandoned(path: string, name: string) {
	const candidates = [join(path, LOCK), join(dirname(path), LOCKS, name)];
	for (const file of candidates) {
		// oxlint-disable-next-line no-await-in-loop -- the first lock decides
		const found = await ifExists(async () => await stat(file));
		if (typeof found === 'undefined') continue;

		using lock = tryLock(file, 'exclusive');
		return typeof lock !== 'undefined';
	}
	return false;
}

async function resolveParent(root: string) {
	const [project, temp] = await Promise.all([realpath(root), realpath(tmpdir())]);
	checkTempParent(project, temp);

	const parent = join(temp, NAMESPACE);
	await mkdir(parent, { recursive: true, mode: 0o700 });
	checkOwner(parent, await lstat(parent), process.getuid?.());
	return { project, parent };
}

/** Another user who can write the directory could swap what a session reads. Windows has no user ID. */
export function checkOwner(path: string, found: Pick<Stats, 'uid' | 'mode'>, user?: number) {
	if (typeof user === 'undefined') return;

	// oxlint-disable-next-line no-bitwise -- reads single permissions of the mode
	const others = found.mode & WRITABLE_BY_OTHERS;
	if (found.uid !== user || others !== 0) {
		throw new AscendoError(
			`Another user can write the temporary directory \`${path}\`. Delete it, or set \`TMPDIR\` to a directory of your own.`,
		);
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
