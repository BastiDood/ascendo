import type { GraderOutcome } from '@ascendo/reporter';

/** How far an Attempt came. */
export type End = 'answered' | 'blocked' | 'errored';

interface Reply {
	/** Whether the Session ended without an error. */
	readonly entry: { readonly completed: boolean };
	/** The grades of the Graders that can end the conversation. */
	readonly checks: Iterable<Pick<GraderOutcome, 'score'>>;
}

/** Only a full score of every blocking Grader lets the next message follow. */
export function endOf({ entry: { completed }, checks }: Reply): End {
	// An errored Session has no reply to check.
	if (!completed) return 'errored';
	return isBlocked(Iterator.from(checks).map(({ score }) => score)) ? 'blocked' : 'answered';
}

/** Whether the scores of the blocking Graders of one reply end the conversation. */
export function isBlocked(scores: Iterable<number>) {
	return Iterator.from(scores).some(score => score < 1);
}
