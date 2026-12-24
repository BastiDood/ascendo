import { constants, copyFile, mkdir, mkdtemp, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { toPosix } from '@ascendo/adapter/paths';
import { once } from '@ascendo/adapter/settle';

import type { Start } from '#run/chain.ts';
import { filesOf } from '#run/evidence/index.ts';
import { removeTree, StagedPath } from '#run/files.ts';
import { forEachInPool } from '#run/pool/index.ts';
import type { StoredEntry } from '#run/store.ts';

import { planWorkspace } from './plan.ts';

// The two flags are disjoint. A case collision on the host must never overwrite another file.
const COPY_MODE = constants.COPYFILE_FICLONE + constants.COPYFILE_EXCL;

/**
 * A Recording supplies the start of every Session that continues it. Those readers share its
 * reconstruction for the Invocation. An Attempt needs its copy only until its Graders settle.
 */
export class FinalWorkspaces {
	readonly #prefix;
	readonly #turns = new Map<string, Promise<string>>();
	readonly #starts = new Memo(listStart);

	constructor(directory: string) {
		this.#prefix = once(async () => {
			await mkdir(directory, { recursive: true });
			return join(directory, 'workspace-');
		});
	}

	async open(disposables: AsyncDisposableStack, start: Start, entry: StoredEntry) {
		const from = await this.startOf(start);
		return await this.#build(from, entry, disposables);
	}

	async startOf(start: Start) {
		if (start.kind === 'world') return start.workspace?.directory;

		const pending = this.#turns.getOrInsertComputed(start.entry.id, async () => {
			const from = await this.startOf(start.origin);
			return await this.#build(from, start.entry);
		});
		return await pending;
	}

	async #build(
		from: string | undefined,
		{ id, evidence }: StoredEntry,
		disposables?: AsyncDisposableStack,
	) {
		if (typeof evidence === 'undefined') {
			throw new TypeError(`Session \`${id}\` has no evidence.`);
		}

		const { directory, changes } = evidence;
		if (typeof from !== 'undefined' && changes.length === 0) return from;

		const { workspace } = filesOf(directory);
		const start = typeof from === 'undefined' ? from : await this.#starts.get(from);
		const { files, directories } = planWorkspace(workspace, changes, start);
		const target = await mkdtemp(await this.#prefix());
		try {
			if (directories.size > 0) {
				await forEachInPool(directories, async path => {
					await mkdir(join(target, path), { recursive: true });
				});
			}

			if (files.size > 0) {
				await forEachInPool(files, async ([path, source]) => {
					await copyFile(join(source, path), join(target, path), COPY_MODE);
				});
			}

			disposables?.use(new StagedPath(target));
			return target;
		} catch (error) {
			await removeTree(target);
			throw error;
		}
	}
}

async function listStart(directory: string) {
	const entries = await readdir(directory, { recursive: true, withFileTypes: true });
	const files: string[] = [];
	const directories: string[] = [];
	for (const entry of entries) {
		const path = toPosix(relative(directory, join(entry.parentPath, entry.name)));

		if (entry.isDirectory()) directories.push(path);
		else if (entry.isFile()) files.push(path);
	}
	return { directory, files, directories };
}
