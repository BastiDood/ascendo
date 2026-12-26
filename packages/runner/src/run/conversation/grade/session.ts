import type { PathMap } from '@ascendo/adapter/locations';
import type { Runtime } from '@ascendo/core';

import type { StoredEvidence } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

import type { FinalWorkspaces } from './workspaces/index.ts';

/** A stored Session of an Attempt with what a Grader needs to read it. */
export interface GradedSession {
	/** The Runtime of the agent. */
	readonly runtime: Runtime;
	/** Puts the directories and the names of the reader back into a stored text. */
	readonly restore: PathMap;
	readonly workspaces: FinalWorkspaces;
	readonly conversation: Pick<PlannedConversation, 'start' | 'messages'>;
	/** The Evidence of the earlier replies. Null when another machine has a part of it. */
	readonly earlier: readonly StoredEvidence[] | null;
	readonly evidence: StoredEvidence;
}
