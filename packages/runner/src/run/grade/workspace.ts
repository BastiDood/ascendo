import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { once } from '@ascendo/adapter/settle';
import type { Workspace, WorkspaceChange, WorkspaceView } from '@ascendo/core';
import { workspacePath } from '@ascendo/core/presets';

import type { Start } from '#run/chain.ts';
import type { FinalWorkspaces, WorkspacePlan } from '#run/finals/index.ts';
import type { StoredEntry } from '#run/store.ts';

interface ChangedSession {
	readonly start: Start;
	readonly entry: StoredEntry;
	readonly changes: readonly WorkspaceChange[];
}

/** The Workspace at each boundary of a Session. A view reads single files where they already are. */
export class SessionWorkspace implements Workspace {
	readonly initial: WorkspaceView;
	readonly start: WorkspaceView;
	readonly end: WorkspaceView;
	readonly changes: readonly WorkspaceChange[];
	readonly #finals: FinalWorkspaces;
	readonly #final: () => Promise<WorkspacePlan>;
	#opening?: Promise<string>;
	#root?: string;

	constructor(finals: FinalWorkspaces, { start, entry, changes }: ChangedSession) {
		this.#finals = finals;
		this.#final = once(async () => await finals.after(start, entry));
		this.initial = new PlannedView(async () => await finals.initial(start));
		this.start = new PlannedView(async () => await finals.before(start));
		this.end = new PlannedView(this.#final);
		this.changes = changes;
	}

	/** Only a check that declared the whole Workspace can use it. */
	get root() {
		if (typeof this.#root === 'undefined') {
			throw new TypeError('The final Workspace is not loaded.');
		}
		return this.#root;
	}

	/** Every check that needs a directory shares one copy. */
	async openRoot(disposables: AsyncDisposableStack) {
		this.#opening ??= this.#copyRoot(disposables);
		this.#root = await this.#opening;
	}

	async #copyRoot(disposables: AsyncDisposableStack) {
		return await this.#finals.open(disposables, await this.#final());
	}

	/** The private copy of a Judge. */
	async copyTo(target: string) {
		const plan = await this.#final();
		await plan.copyTo(target);
	}
}

// One decoded file per boundary. Budget two bytes per UTF-16 code unit.
const MAX_TEXT_LENGTH = 1024 * 1024;
type Text = string | null | undefined;

export class PlannedView implements WorkspaceView {
	readonly #plan: () => Promise<WorkspacePlan>;
	readonly #pending = new Map<string, Promise<Text>>();
	#last?: { path: string; text: Text };

	constructor(plan: () => Promise<WorkspacePlan>) {
		this.#plan = once(plan);
	}

	async exists(path: string) {
		const source = await this.#sourceOf(path);
		return typeof source !== 'undefined';
	}

	async readText(path: string) {
		return this.#last?.path === path
			? this.#last.text
			: await this.#pending.getOrInsertComputed(path, this.#readOnce);
	}

	readonly #readOnce = async (path: string) => {
		try {
			const text = await this.#read(path);
			if (typeof text !== 'string' || text.length <= MAX_TEXT_LENGTH) {
				this.#last = { path, text };
			}

			return text;
		} finally {
			this.#pending.delete(path);
		}
	};

	async #read(path: string) {
		const source = await this.#sourceOf(path);
		if (typeof source === 'undefined') return;

		const content = await readFile(join(source, path));
		if (content.includes(0)) return null;

		try {
			return new TextDecoder('utf-8', { fatal: true }).decode(content);
		} catch (error) {
			if (error instanceof TypeError) return null;
			throw error;
		}
	}

	/** The directory that has the file. Its name matches with case on every system. */
	async #sourceOf(path: string) {
		const name = workspacePath(path);
		const { files } = await this.#plan();
		return files.get(name);
	}
}
