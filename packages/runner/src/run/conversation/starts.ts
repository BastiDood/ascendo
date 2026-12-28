import { constants, cp } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { AscendoError } from '@ascendo/core';

import { createTemplate } from '#database/index.ts';
import type { Server } from '#servers/index.ts';
import { hashWorkspace } from '#snapshots/index.ts';
import type { Start, WorkspaceSource } from '#suite/index.ts';

/** The keys describe the Workspace as it was when Ascendo read the Suite. No session may start from another one. */
export class ChangedWorkspaceError extends AscendoError {
	override readonly name = 'ChangedWorkspaceError';
	readonly case: string;

	constructor(evalCase: string) {
		super(
			`The \`+workspace/\` of case \`${evalCase}\` changed after Ascendo read the suite. Run the command again.`,
		);
		this.case = evalCase;
	}
}

/**
 * What the first message of a conversation starts from. The Sessions and the Graders of every harness
 * share it. An edit of the Suite after the copy reaches none of them.
 */
export class StartStates {
	readonly #directory: string;
	#copies = 0;
	readonly #workspaces = new Memo(async (start: Start) => await this.#copy(start));
	readonly #templates = new Memo(async (server: Server) => await createTemplate(server));

	/** The copies of the Workspaces go below `directory`. */
	constructor(directory: string) {
		this.#directory = directory;
	}

	/** The copy of `+workspace/`. The first request makes it. Absent without a Workspace. */
	async workspace(start: Start) {
		return await this.#workspaces.get(start);
	}

	/** Every session deserializes a copy. */
	async template(server: Server) {
		return await this.#templates.get(server);
	}

	/** A link is copied as what it points at, so that no session reaches a file that the key does not cover. */
	async #copy({
		id,
		workspace,
	}: Pick<Start, 'id' | 'workspace'>): Promise<WorkspaceSource | undefined> {
		if (typeof workspace === 'undefined') return;

		const directory = join(this.#directory, String(this.#copies++));
		await cp(workspace.directory, directory, {
			recursive: true,
			dereference: true,
			mode: constants.COPYFILE_FICLONE,
		});
		const hashes = await hashWorkspace(directory);
		if (!sameFiles(hashes, workspace.hashes)) throw new ChangedWorkspaceError(id);
		return { directory, hashes };
	}
}

function sameFiles(copied: ReadonlyMap<string, string>, read: ReadonlyMap<string, string>) {
	return (
		copied.size === read.size &&
		copied.entries().every(([path, hash]) => read.get(path) === hash)
	);
}
