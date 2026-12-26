import type { Scheduling } from '@ascendo/core/harness';

import type { PlannedConversation } from '#suite/index.ts';

import { longestJudge } from './grade/index.ts';

/**
 * The Sessions and the Votes that the longest remaining path of the Case takes from the message at
 * `index` on. The scheduler starts the longest path first.
 */
export function priorityOf(
	{ messages, case: { judges } }: Pick<PlannedConversation, 'messages' | 'case'>,
	index: number,
	votes: Scheduling['votes'],
) {
	return messages.length - index + longestJudge(judges, votes);
}
