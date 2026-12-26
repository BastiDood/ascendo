import { settleAll } from '@ascendo/adapter/settle';
import type { Scheduling } from '@ascendo/core/harness';

import type { Judge } from '#suite/discover/index.ts';

export async function castVotes<T>(
	count: number,
	order: Scheduling['votes'],
	cast: (vote: number, remaining: number) => Promise<T>,
) {
	const ballots: T[] = [];
	if (voteSteps(count, order) === 2) ballots.push(await cast(1, 2));

	const start = ballots.length + 1;
	const others = await settleAll(
		Array.from(
			{ length: count - ballots.length },
			async (_, index) => await cast(start + index, 1),
		),
	);
	return [...ballots, ...others];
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
