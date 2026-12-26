import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { once } from '@ascendo/adapter/settle';

import type { Start } from '#run/chain.ts';
import { filesOf } from '#run/evidence/index.ts';
import { StagedPath } from '#run/files.ts';
import type { StoredEntry } from '#run/store.ts';

import { WorkspacePlan } from './plan.ts';

export { WorkspacePlan } from './plan.ts';

/**
 * The Workspaces before and after each message of an Attempt. The Store has only the files that each
 * Session wrote. A reader of single files needs no copy.
 */
export class FinalWorkspaces {
	readonly #prefix;
	readonly #starts = new Memo(async (directory: string) => await WorkspacePlan.read(directory));

	constructor(directory: string) {
		this.#prefix = once(async () => {
			await mkdir(directory, { recursive: true });
			return join(directory, 'workspace-');
		});
	}

	/** Before the first message of the Attempt. */
	async initial(start: Start): Promise<WorkspacePlan> {
		return start.kind === 'turn'
			? await this.initial(start.origin)
			: await this.before(start);
	}

	async before(start: Start) {
		if (start.kind === 'turn') return await this.after(start.origin, start.entry);

		const { workspace } = start;
		return typeof workspace === 'undefined'
			? WorkspacePlan.EMPTY
			: await this.#starts.get(workspace.directory);
	}

	async after(start: Start, { id, evidence }: StoredEntry): Promise<WorkspacePlan> {
		if (typeof evidence === 'undefined') {
			throw new TypeError(`Session \`${id}\` has no evidence.`);
		}

		const plan = await this.before(start);
		const { directory, changes } = evidence;
		if (changes.length === 0) return plan;

		const { workspace } = filesOf(directory);
		return plan.after(workspace, changes);
	}

	/** A private directory with the files of the plan. */
	async open(disposables: AsyncDisposableStack, plan: WorkspacePlan) {
		const target = await mkdtemp(await this.#prefix());
		disposables.use(new StagedPath(target));
		await plan.copyTo(target);
		return target;
	}
}
