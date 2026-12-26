import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { once } from '@ascendo/adapter/settle';

import { filesOf } from '#evidence/index.ts';
import { StagedPath } from '#files/index.ts';
import type { StoredEvidence } from '#store/index.ts';
import type { Start } from '#suite/keys.ts';

import { WorkspacePlan } from './plan.ts';

export { WorkspacePlan };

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

	async after(start: Start, evidence: StoredEvidence) {
		return changed(await this.before(start), evidence);
	}

	/** A check that declares only other Evidence can still ask for it on a machine that lacks a part. */
	async before(start: Start) {
		const { earlier } = start;
		if (typeof earlier === 'undefined') {
			throw new TypeError('This machine lacks the Evidence of an earlier message.');
		}

		const initial = await this.initial(start);
		return earlier.reduce((plan, evidence) => changed(plan, evidence), initial);
	}

	/** Before the first message of the Attempt. */
	async initial({ root: { workspace } }: Start) {
		return typeof workspace === 'undefined'
			? WorkspacePlan.EMPTY
			: await this.#starts.get(workspace.directory);
	}

	/** A private directory with the files of the plan. */
	async open(disposables: AsyncDisposableStack, plan: WorkspacePlan) {
		const target = await mkdtemp(await this.#prefix());
		disposables.use(new StagedPath(target));
		await plan.copyTo(target);
		return target;
	}
}

function changed(plan: WorkspacePlan, { directory, changes }: StoredEvidence) {
	if (changes.length === 0) return plan;

	const { workspace } = filesOf(directory);
	return plan.after(workspace, changes);
}
