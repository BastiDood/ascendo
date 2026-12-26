import type { PathMap } from '@ascendo/adapter/locations';
import type { Runtime } from '@ascendo/core';

import type { StoredEvidence } from '#store/index.ts';
import type { Start } from '#suite/keys.ts';

import type { FinalWorkspaces } from './workspaces/index.ts';

export type Loading = Promise<void> | undefined;

/** A stored Session with what a Grader needs to read it. */
export interface GradedSession {
	/** The Runtime of the agent. */
	readonly runtime: Runtime;
	readonly restore: PathMap;
	readonly finals: FinalWorkspaces;
	readonly evidence: StoredEvidence;
	readonly start: Start;
}

export class EvidenceError extends Error {
	override readonly name = 'EvidenceError';
}
