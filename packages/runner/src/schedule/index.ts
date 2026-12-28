import type { RunRecord } from '@ascendo/reporter';

import type { ReadRun } from '#score/index.ts';

import { asksForMore, demandOf, NOTHING_ASKED, type Demand, type ScheduledCase } from './demand.ts';

export { scheduledCases } from './cases.ts';
export type { Demand, ScheduledCase };

export interface Schedule<Run extends ReadRun> {
	readonly cases: readonly ScheduledCase[];
	/** The most Attempts of each Case in each Condition. */
	readonly limit: number;
	/** Brings each Case to the Attempts that it needs. Returns every Run of those Attempts. */
	readonly bring: (demand: Demand) => Promise<readonly Run[]>;
}

/**
 * Gives each Role one more Attempt of all its Cases at a time until its Verdict is known. A Run without
 * a result ends the schedule. No Verdict could read the Attempts after it.
 */
export async function schedule<Run extends ReadRun = RunRecord>({
	cases,
	limit,
	bring,
}: Schedule<Run>) {
	let runs: readonly Run[] = [];
	let last = NOTHING_ASKED;
	while (runs.every(run => hasResult(run))) {
		const next = demandOf(cases, runs, limit, last);
		if (!asksForMore(next, last)) break;

		// oxlint-disable-next-line no-await-in-loop -- each step depends on the scores of the last one
		runs = await bring(next);
		last = next;
	}
	return runs;
}

function hasResult({ status }: ReadRun) {
	switch (status) {
		case 'completed':
		case 'blocked':
			return true;
		case 'errored':
		case 'interrupted':
			return false;
	}
}
