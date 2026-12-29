import { settleAll } from '@ascendo/adapter/settle';
import { AscendoError } from '@ascendo/core';
import type { JudgeOutcome, Scheduling } from '@ascendo/core/harness';
import { VoteVerdict, voteErrorText, type VoteError } from '@ascendo/reporter';
import { z } from 'zod';

import { JudgeError, type VoteSession } from '#run/conversation/grade/errors.ts';
import type { Judge } from '#suite/discover/index.ts';

/** Only invalid output permits another Session. Keep validation details out of the report. */
export class InvalidVoteError extends AscendoError {
	override readonly name = 'InvalidVoteError';
	readonly voteError: VoteError;
	readonly session: JudgeOutcome['session'];

	constructor(voteError: VoteError, session: JudgeOutcome['session'], options?: ErrorOptions) {
		super(voteErrorText(voteError), options);
		this.voteError = voteError;
		this.session = session;
	}
}

export function readVote(vote: VoteSession, { result, session }: JudgeOutcome) {
	switch (result.type) {
		case 'failure':
			throw new JudgeError(vote, { reason: result.reason, session });
		case 'invalid_output':
			return new InvalidVoteError({ ...vote, reason: result.reason }, session);
		case 'output':
			try {
				return VoteVerdict.parse(result.value);
			} catch (error) {
				if (!(error instanceof z.ZodError)) throw error;
				return new InvalidVoteError({ ...vote, reason: 'invalid_verdict' }, session, {
					cause: error,
				});
			}
	}
}

export interface VoteRequest {
	readonly vote: number;
	readonly remaining: number;
	readonly retry: number;
}

export async function castVotes<T>(
	count: number,
	order: Scheduling['votes'],
	maxRetries: number,
	cast: (request: VoteRequest) => Promise<T | InvalidVoteError>,
) {
	const ballots: T[] = [];
	if (voteSteps(count, order) === 2) {
		const first = await voteAt(1, 2);
		if (first instanceof InvalidVoteError) return first;
		ballots.push(first);
	}

	const start = ballots.length + 1;
	const others = await settleAll(
		Array.from(
			{ length: count - ballots.length },
			async (_, index) => await voteAt(start + index, 1),
		),
	);
	for (const ballot of others) {
		if (ballot instanceof InvalidVoteError) return ballot;
		ballots.push(ballot);
	}
	return ballots;

	async function voteAt(vote: number, remaining: number) {
		let retry = 0;
		while (true) {
			// oxlint-disable-next-line no-await-in-loop -- Only invalid output permits another Session.
			const result = await cast({ vote, remaining, retry });
			if (!(result instanceof InvalidVoteError) || retry >= maxRetries) return result;
			++retry;
		}
	}
}

/** The Votes of the slowest Judge that wait for each other. */
export function longestJudge(
	judges: Iterable<Pick<Judge, 'frontMatter'>>,
	order: Scheduling['votes'],
) {
	let steps = 0;
	for (const { frontMatter } of judges) {
		steps = Math.max(steps, voteSteps(frontMatter.votes, order));
	}
	return steps;
}

/** The first Vote adds a dependency only when other Votes wait for it. */
function voteSteps(count: number, order: Scheduling['votes']) {
	if (count === 1) return 1;
	return order === 'first-then-parallel' ? 2 : 1;
}
