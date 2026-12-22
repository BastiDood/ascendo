import { constants, cp } from 'node:fs/promises';
import { join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';

import {
	digestSnapshot,
	digestValue,
	digestWithImports,
	type ModuleGraph,
	type WorkspaceSnapshot,
} from './digest/index.ts';
import type { Case, Conversation } from './discover/index.ts';

/** A case or a conversation. Its `+world.ts` and workspace start a job that continues no turn. */
export type StartOrigin = Pick<Case | Conversation, 'directory' | 'workspace'>;

/** What every session that starts at an origin loads. */
export interface StartCopy {
	/** The copy of `+workspace/`; absent without one. */
	readonly workspace?: WorkspaceSnapshot;
	/** The digest of `+world.ts`, its imports, and the files of the copy, which the session keys cover. */
	readonly digest: string;
}

/**
 * One copy of the `+workspace/` of every start of the cases, so that an edit during the invocation
 * changes no session and no key. A link is copied as what it points at, so that no session reaches
 * a file that the digest does not cover.
 */
export async function copyStarts(modules: ModuleGraph, cases: Iterable<Case>, directory: string) {
	const origins = new Set<StartOrigin>();
	for (const evalCase of cases) origins.add(evalCase.continues?.conversation ?? evalCase);

	return new Map(
		await settleAll(
			origins.values().map(async (origin, index) => {
				const target = join(directory, String(index));
				return [origin, await copyStart(modules, origin, target)] as const;
			}),
		),
	);
}

/** The copy that `copyStarts` made of an origin. */
export function startCopyOf(starts: ReadonlyMap<StartOrigin, StartCopy>, origin: StartOrigin) {
	const copy = starts.get(origin);
	if (typeof copy === 'undefined') {
		throw new TypeError(`The start \`${origin.directory}\` was not copied.`);
	}
	return copy;
}

async function copyStart(
	modules: ModuleGraph,
	{ directory, workspace }: StartOrigin,
	target: string,
) {
	const world = await digestWithImports(modules, directory, ['+world.ts']);

	if (typeof workspace === 'undefined') return { digest: digestValue({ world }) };

	await cp(workspace, target, {
		recursive: true,
		dereference: true,
		mode: constants.COPYFILE_FICLONE,
	});
	const { digest: workspaceDigest, hashes } = await digestSnapshot(target, ['.'], target);
	const digest = digestValue({ world, workspace: workspaceDigest });
	return { workspace: { directory: target, hashes }, digest };
}
