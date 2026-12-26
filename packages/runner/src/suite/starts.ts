import { readFile } from 'node:fs/promises';
import { relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import { settleAll } from '@ascendo/adapter/settle';

import { digestEntries, digestValue, workspaceHashes, type Entry } from '#digest.ts';
import { listLinkedFiles } from '#files/index.ts';
import { forEachInPool } from '#pool/index.ts';
import {
	digestWithImports,
	SourceFiles,
	type ModuleGraph,
	type SourceDigest,
} from '#sources/index.ts';

import { conversationOf, type Case } from './discover/index.ts';

/** What a root Case starts every conversation from. */
export interface Start extends SourceDigest {
	/** The ID of the root Case. */
	readonly id: string;
	/** Its `+workspace/`. Absent without one. */
	readonly workspace?: WorkspaceSource;
	/** The digest of `+world.ts`, its imports, and the files of `+workspace/`, which the session keys cover. */
	readonly digest: string;
}

export interface WorkspaceSource {
	readonly directory: string;
	/** The exact hash of each file by its POSIX path when the keys were computed. */
	readonly hashes: ReadonlyMap<string, string>;
}

/** The start of the conversation of each case by its root Case. It reads the Suite and copies nothing. */
export async function digestStarts(modules: ModuleGraph, cases: Iterable<Case>) {
	const roots = new Set<Case>();
	for (const evalCase of cases) {
		const [root] = conversationOf(evalCase);
		roots.add(root);
	}

	const sources = new SourceFiles();
	return new Map(
		await settleAll(roots.values().map(async root => [root, await digestStart(root)] as const)),
	);

	async function digestStart({ id, directory, workspace }: Case): Promise<Start> {
		const { digest: world, external } = await digestWithImports(modules, sources, directory, [
			'+world.ts',
		]);

		if (typeof workspace === 'undefined') {
			return { id, digest: digestValue({ world }), external };
		}

		const { digest, hashes } = await digestWorkspace(workspace);
		return {
			id,
			digest: digestValue({ world, workspace: digest }),
			external,
			workspace: { directory: workspace, hashes },
		};
	}
}

/** Portable hashes make the keys of clones agree. Exact hashes tell whether a copy holds the same bytes. */
async function digestWorkspace(directory: string) {
	const hashes = new Map<string, string>();
	const entries: Entry[] = [];
	await forEachInPool(await listLinkedFiles(directory), async file => {
		const path = toPosix(relative(directory, file));
		const { exact, portable } = workspaceHashes(await readFile(file));
		hashes.set(path, exact);
		entries.push({ path, hash: portable });
	});
	return { digest: digestEntries(entries), hashes };
}
