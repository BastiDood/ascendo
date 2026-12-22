import { copyFile, constants, mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { posixBelow } from '@ascendo/adapter/paths';
import { settleAll } from '@ascendo/adapter/settle';

import type { Start, TurnStart } from './chain.ts';
import { filesOf } from './evidence/index.ts';
import { copyTree } from './files.ts';
import type { StoredEntry } from './store.ts';
import { TemporaryDirectory } from './temporary.ts';

/**
 * The final workspaces of sessions. The store keeps only the files that a session changed. A grader
 * reads the whole workspace. It is thus put together from the start of the session. The sessions
 * that continue a turn share its workspace for the whole invocation.
 */
export class FinalWorkspaces {
	readonly #directory: string;
	readonly #turns = new Map<string, Promise<string>>();

	constructor(directory: string) {
		this.#directory = directory;
	}

	/** The caller disposes of the workspace after its last reader. */
	async open(entry: StoredEntry, start: Start, disposables: AsyncDisposableStack) {
		const from = await this.#startOf(start);
		if (entry.evidence?.changes.length === 0 && typeof from === 'string') return from;

		const { path } = disposables.use(
			await TemporaryDirectory.at(join(this.#directory, crypto.randomUUID())),
		);
		await fill(path, entry, from);
		return path;
	}

	async #startOf(start: Start) {
		return start.kind === 'world'
			? start.workspace?.directory
			: await this.#turns.getOrInsertComputed(
					start.entry.id,
					async () => await this.#build(start),
				);
	}

	// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- the start of a turn is the end of another one
	async #build({ entry, origin }: TurnStart): Promise<string> {
		const from = await this.#startOf(origin);
		if (entry.evidence?.changes.length === 0 && typeof from === 'string') return from;

		const target = join(this.#directory, entry.id);
		await mkdir(target, { recursive: true });
		await fill(target, entry, from);
		return target;
	}
}

async function fill(target: string, { id, evidence }: StoredEntry, from?: string) {
	if (typeof evidence === 'undefined') throw new TypeError(`Session \`${id}\` has no evidence.`);
	if (typeof from === 'string') await copyTree(from, target);

	const { directory, changes } = evidence;
	const { gone = [], written = [] } = Object.groupBy(changes, ({ status }) =>
		status === 'deleted' ? 'gone' : 'written',
	);
	// A deleted file can make room for a directory of the same name.
	await settleAll(gone.map(async ({ path }) => await rm(inside(target, path), { force: true })));
	const { workspace } = filesOf(directory);
	await settleAll(
		written.map(async ({ path }) => {
			const file = inside(target, path);
			// An emptied directory can make room for a file of the same name.
			await rm(file, { recursive: true, force: true });
			await mkdir(dirname(file), { recursive: true });
			await copyFile(join(workspace, path), file, constants.COPYFILE_FICLONE);
		}),
	);
}

function inside(target: string, path: string) {
	const file = resolve(target, path);
	// Another machine can have written the entry.
	if (typeof posixBelow(target, file) === 'undefined') {
		throw new TypeError(`The stored change \`${path}\` is outside the workspace.`);
	}
	return file;
}
