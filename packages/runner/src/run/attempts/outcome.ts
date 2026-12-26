/** Where a reply leaves its Attempt. Only an `open` one gets another message. */
export type Standing = 'open' | FinalStanding;
export type FinalStanding = 'completed' | 'blocked' | 'errored';

/** Whether the scores of the blocking Graders of one reply end the conversation. */
export function isBlocked(scores: Iterable<number>) {
	return Iterator.from(scores).some(score => score < 1);
}
