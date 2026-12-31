import type { Scheduling } from '@ascendo/core/harness';

import type { PlannedMessage } from '#suite/index.ts';

import { longestJudge } from './grade/index.ts';

interface RankedMessage extends Pick<PlannedMessage, 'path'> {
	readonly case: Pick<PlannedMessage['case'], 'judges'>;
}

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
		const { judges } = message.case;
		if (priority.after > 0) {
			// The other Judges start alongside the children once the Blocking Graders finish.
			if (own) {
				const others = judges
					.values()
					.filter(({ frontMatter }) => !frontMatter.blockOnFailure);
				priority.after = Math.max(priority.after, longestJudge(others, votes));
			}

			const blocking = judges
				.values()
				.filter(({ frontMatter }) => frontMatter.blockOnFailure);
			priority.send = 1 + longestJudge(blocking, votes) + priority.after;
		} else if (own) {
			// No follow-up needs the reply. All Judges can start together.
			priority.send = 1 + longestJudge(judges, votes);
		} else {
			continue;
		}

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
