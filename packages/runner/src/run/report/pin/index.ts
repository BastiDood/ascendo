import type { RunRecord, FinishedRun, PinInputs, PlannedInputs } from '@ascendo/reporter';

import type { Pin } from '#pin/file.ts';
import { observationsOf } from '#pin/observed.ts';
import type { ReadCase } from '#score/index.ts';
import { VersionCollector } from '#versions/index.ts';

import { comparePin } from './compare.ts';

export type { Pin };

interface Comparison {
	readonly shared: PlannedInputs;
	readonly finished: readonly FinishedRun[];
	readonly runs: readonly RunRecord[];
	readonly cases: readonly ReadCase[];
	readonly pinned: Pin | undefined;
	/** The Runs support a Verdict. */
	readonly isJudged: boolean;
}

/** Record the inputs of every report even when there is no current Pin. */
export function compareWithPin({ shared, finished, runs, cases, pinned, isJudged }: Comparison) {
	const inputs = {
		...shared,
		versions: versionsOf(finished),
		observed: observationsOf(shared, finished),
	} satisfies PinInputs;

	return typeof pinned === 'undefined'
		? { inputs }
		: { inputs, pin: comparePin(pinned, { inputs, cases, runs, isJudged }) };
}

/** The harness versions behind the runs of each condition without an error, which a pin holds. */
function versionsOf(runs: Iterable<FinishedRun>) {
	const collectors = { baseline: new VersionCollector(), plugin: new VersionCollector() };
	for (const { status, condition, versions } of runs) {
		if (status !== 'errored') collectors[condition].add(versions);
	}
	return {
		baseline: collectors.baseline.collect(),
		plugin: collectors.plugin.collect(),
	};
}
