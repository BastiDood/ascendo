import type { Scheduling } from '@ascendo/core/harness';

import type { PlannedMessage } from '#suite/index.ts';

interface RankedMessage extends Pick<PlannedMessage, 'path'> {
	readonly case: Pick<PlannedMessage['case'], 'judges'>;
}

export type PriorityAt = ReturnType<typeof prioritiesOf>;

/** The longest path of Sessions for each message needed by this set of Cases. */
export function prioritiesOf(
	messages: readonly RankedMessage[],
	votes: Scheduling['votes'],
	cases: Pick<ReadonlySet<number>, 'has'>,
) {
	const priorities = messages.map(() => ({ send: 0, after: 0 }));

	// The plan places each parent before its children. Visit it once all its branches have contributed.
	for (let index = messages.length - 1; index >= 0; --index) {
		const message = messages[index];
		if (typeof message === 'undefined') throw new TypeError(`No message \`${index}\`.`);

		const priority = priorityAt(index);
		const own = cases.has(index);
		if (!own && priority.after === 0) continue;

		// Only a Blocking Judge lies on the path to a later message.
		let longest = priority.after;
		for (const { frontMatter } of message.case.judges) {
			if (!own && !frontMatter.blockOnFailure) continue;

			const after = frontMatter.blockOnFailure ? priority.after : 0;
			longest = Math.max(longest, voteSteps(frontMatter.votes, votes) + after);
		}
		priority.send = 1 + longest;

		const before = message.path.at(-2);
		if (typeof before === 'undefined') continue;

		const parent = priorityAt(before);
		parent.after = Math.max(parent.after, priority.send);
	}
	return priorityAt;

	function priorityAt(index: number) {
		const priority = priorities[index];
		if (typeof priority === 'undefined') throw new TypeError(`No message \`${index}\`.`);
		return priority;
	}
}

/** The first Vote adds a dependency only when other Votes wait for it. */
export function voteSteps(count: number, order: Scheduling['votes']) {
	if (count === 1) return 1;
	return order === 'first-then-parallel' ? 2 : 1;
}
