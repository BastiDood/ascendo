import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { once } from '@ascendo/adapter/settle';

import { filesOf } from '#evidence/index.ts';
import { StagedPath } from '#files/index.ts';
import type { StartStates } from '#run/conversation/starts.ts';
import type { StoredEvidence } from '#store/index.ts';
import type { Start } from '#suite/index.ts';

import { WorkspacePlan } from './plan.ts';

export { WorkspacePlan };

/** Where a message of an Attempt begins: the start of the conversation and what each earlier message changed. */
export interface Beginning {
	readonly start: Start;
	/** Null when another machine has a part of it. */
	readonly earlier: readonly StoredEvidence[] | null;
}

/**
 * The Workspaces before and after each message of an Attempt. The Store has only the files that each
 * Session wrote. A reader of single files needs no copy.
 */
export class FinalWorkspaces {
	readonly #prefix;
	readonly #starts: Pick<StartStates, 'workspace'>;
	readonly #plans = new Memo(async (directory: string) => await WorkspacePlan.read(directory));

	constructor(directory: string, starts: Pick<StartStates, 'workspace'>) {
		this.#starts = starts;
		this.#prefix = once(async () => {
			await mkdir(directory, { recursive: true });
			return join(directory, 'workspace-');
		});
	}

	async after(begin: Beginning, evidence: StoredEvidence) {
		return changed(await this.before(begin), evidence);
	}

	/** A check that declares only other Evidence can still ask for it on a machine that lacks a part. */
	async before(begin: Beginning) {
		const { earlier } = begin;
		if (earlier === null) {
			throw new TypeError('This machine lacks the Evidence of an earlier message.');
		}

		const initial = await this.initial(begin);
		return earlier.reduce((plan, evidence) => changed(plan, evidence), initial);
	}

	/** Before the first message of the Attempt. */
	async initial({ start }: Pick<Beginning, 'start'>) {
		const workspace = await this.#starts.workspace(start);
		return typeof workspace === 'undefined'
			? WorkspacePlan.EMPTY
			: await this.#plans.get(workspace.directory);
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
