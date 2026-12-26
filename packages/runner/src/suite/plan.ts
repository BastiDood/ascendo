import type { Scheduling } from '@ascendo/core/harness';
import { CONDITIONS, type Condition } from '@ascendo/reporter';
import type { NonEmptyTuple } from 'type-fest';

import { voteSteps } from '#run/schedule.ts';

import { conversationOf, type Case, type Judge } from './discover/index.ts';

/** What every Attempt of one Case in one Condition shares. */
export interface PlannedConversation {
	readonly case: Case;
	readonly condition: Condition;
	/** The Cases whose messages each Attempt sends from the root Case to `case`. */
	readonly messages: NonEmptyTuple<Case>;
}

export function planConversations(cases: readonly Case[]) {
	return CONDITIONS.flatMap(condition =>
		cases.map(
			subject =>
				({
					case: subject,
					condition,
					messages: conversationOf(subject),
				}) satisfies PlannedConversation,
		),
	);
}

export function longestJudge(judges: Iterable<Judge>, order: Scheduling['votes']) {
	let steps = 0;
	for (const { frontMatter } of judges) {
		steps = Math.max(steps, voteSteps(frontMatter.votes, order));
	}
	return steps;
}

interface NextMessage {
	/** The number of messages of the Case. */
	readonly messages: number;
	/** The index of the next one. */
	readonly message: number;
	/** The Votes of the slowest Judge of the Case that wait for each other. */
	readonly judgeSteps: number;
}

/** The Sessions and the Votes that the longest remaining path of a Case still takes with the next message. */
export function messagePriority({ messages, message, judgeSteps }: NextMessage) {
	return messages - message + judgeSteps;
}
