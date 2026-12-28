import { sessionTotal, type FinishedRun, type RunRecord } from '@ascendo/reporter';
import { mean, fsum } from 'd3-array';

import { tokenCount } from '#render/page/ui/tokens.ts';

export type AttemptMeans = ReturnType<typeof meansOf>;

/** Each mean includes only Attempts that reported the measure for every message. */
export function meansOf(runs: readonly RunRecord[]) {
	const counted: FinishedRun[] = [];
	for (const run of runs) {
		switch (run.status) {
			case 'completed':
			case 'blocked':
				counted.push(run);
				break;
			case 'errored':
			case 'interrupted':
				break;
		}
	}

	const cost = mean(counted, run => sessionTotal(run, 'costUsd'));
	const duration = mean(counted, run => sessionTotal(run, 'durationMs'));
	return {
		// Equal displayed costs must land on the same point.
		Cost: typeof cost === 'number' ? Math.round(cost * 100) / 100 : null,
		Tokens: mean(counted, attemptTokens) ?? null,
		Turns: mean(counted, run => sessionTotal(run, 'turns')) ?? null,
		Duration: typeof duration === 'number' ? Math.round(duration) / 1000 : null,
	};
}

function attemptTokens({ messages }: FinishedRun) {
	let total = 0;
	for (const {
		session: { usage },
	} of messages) {
		if (typeof usage === 'undefined') return;
		total += fsum(Object.values(usage), tokenCount);
	}
	return total;
}
