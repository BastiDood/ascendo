import type { PathMap } from '@ascendo/adapter/locations';
import type { Runtime } from '@ascendo/core';

import type { Slots } from '#run/schedule.ts';

import { CheckEvidence } from './checks/index.ts';
import type { GradedSession } from './session.ts';
import type { FinalWorkspaces } from './workspaces/index.ts';

/** Opens stored Sessions for the Graders of one harness. */
export class EvidencePool {
	readonly #slots: Slots;
	readonly #runtime: Runtime;
	readonly #restore: PathMap;
	readonly #workspaces: FinalWorkspaces;

	/** `slots` bounds the Sessions whose Transcripts the Code Graders hold in memory. */
	constructor(slots: Slots, runtime: Runtime, restore: PathMap, workspaces: FinalWorkspaces) {
		this.#slots = slots;
		this.#runtime = runtime;
		this.#restore = restore;
		this.#workspaces = workspaces;
	}

	session(session: Pick<GradedSession, 'conversation' | 'earlier' | 'evidence'>) {
		return {
			...session,
			runtime: this.#runtime,
			restore: this.#restore,
			workspaces: this.#workspaces,
		} satisfies GradedSession;
	}

	/** Keeps the Evidence of a session open for its Code Graders until `read` settles. */
	async use<T>(
		session: GradedSession,
		priority: number,
		read: (evidence: CheckEvidence) => Promise<T>,
	) {
		return await this.#slots.run(priority, async () => {
			await using evidence = new CheckEvidence(session);
			return await read(evidence);
		});
	}
}
