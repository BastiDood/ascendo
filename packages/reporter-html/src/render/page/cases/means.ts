import { sessionTotal, type FinishedRun, type RunRecord } from '@ascendo/reporter';
import { mean } from 'd3-array';

import { TOKENS, tokenCount } from '#render/page/ui/tokens.ts';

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
		Tokens: meanTokens(counted),
		Turns: mean(counted, run => sessionTotal(run, 'turns')) ?? null,
		Duration: typeof duration === 'number' ? Math.round(duration) / 1000 : null,
	};
}

/** All categories share a denominator so their means add up to the plotted total. */
function meanTokens(runs: readonly FinishedRun[]) {
	const totals = {
		inputTokens: 0,
		cacheReadInputTokens: 0,
		cacheCreationInputTokens: 0,
		outputTokens: 0,
	};
	let count = 0;
	for (const { messages } of runs) {
		const usage = messages.map(({ session }) => session.usage);
		if (!usage.every(item => typeof item !== 'undefined')) continue;
		++count;
		for (const models of usage) {
			for (const model of Object.values(models)) {
				for (const { key } of TOKENS) totals[key] += model[key];
			}
		}
	}

	if (count === 0) return null;

	const total = tokenCount(totals) / count;

	for (const { key } of TOKENS) totals[key] /= count;
	return { total, categories: totals };
}
