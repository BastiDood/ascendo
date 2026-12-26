import { constants, cp } from 'node:fs/promises';
import { join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import type { Promisable } from 'type-fest';

import { digestValue } from '#digest.ts';
import {
	digestWorkspace,
	digestWithImports,
	SourceFiles,
	type ModuleGraph,
	type SourceDigest,
	type WorkspaceSnapshot,
} from '#sources/index.ts';

import { conversationOf, type Case } from './discover/index.ts';

/** A root Case. Its `+world.ts` and its Workspace start each conversation. */
export type StartOrigin = Pick<Case, 'directory' | 'workspace'>;

/** What every session that starts at an origin loads. */
export interface StartCopy extends SourceDigest {
	/** The copy of `+workspace/`; absent without one. */
	readonly workspace?: WorkspaceSnapshot;
	/** The digest of `+world.ts`, its imports, and the files of `+workspace/`, which the session keys cover. */
	readonly digest: string;
}

/**
 * One copy of the `+workspace/` of every start of the cases, so that an edit during the invocation
 * changes no session and no key. A link is copied as what it points at, so that no session reaches
 * a file that the digest does not cover.
 */
export async function copyStarts(modules: ModuleGraph, cases: Iterable<Case>, directory: string) {
	return await loadStarts(modules, cases, async (source, index) => {
		const target = join(directory, String(index));
		await cp(source, target, {
			recursive: true,
			dereference: true,
			mode: constants.COPYFILE_FICLONE,
		});
		return target;
	});
}

/** The digests alone for a command that starts no session. */
export async function digestStarts(modules: ModuleGraph, cases: Iterable<Case>) {
	// Such a command must not read the Workspace of the Suite as a copy.
	const digests: ReadonlyMap<StartOrigin, SourceDigest> = await loadStarts(
		modules,
		cases,
		source => source,
	);
	return digests;
}

/** `place` returns the directory to read the `+workspace/` of a start from. */
async function loadStarts(
	modules: ModuleGraph,
	cases: Iterable<Case>,
	place: (source: string, index: number) => Promisable<string>,
) {
	const origins = new Set<StartOrigin>();
	for (const evalCase of cases) {
		const [root] = conversationOf(evalCase);
		origins.add(root);
	}

	const sources = new SourceFiles();
	return new Map(
		await settleAll(
			origins
				.values()
				.map(async (origin, index) => [origin, await loadStart(origin, index)] as const),
		),
	);

	async function loadStart(
		{ directory, workspace: source }: StartOrigin,
		index: number,
	): Promise<StartCopy> {
		const { digest: world, external } = await digestWithImports(modules, sources, directory, [
			'+world.ts',
		]);

		if (typeof source === 'undefined') return { digest: digestValue({ world }), external };

		const placed = await place(source, index);
		const { digest: workspace, hashes } = await digestWorkspace(placed);
		return {
			digest: digestValue({ world, workspace }),
			external,
			workspace: { directory: placed, hashes },
		};
	}
}

export function startOf<Start>(starts: ReadonlyMap<StartOrigin, Start>, origin: StartOrigin) {
	const start = starts.get(origin);
	if (typeof start === 'undefined') {
		throw new TypeError(`The start \`${origin.directory}\` is unknown.`);
	}
	return start;
}
