import {
	isCounted,
	type ComparedCaseSummary,
	type FinishedRun,
	type PinInputs,
	type PlannedInputs,
} from '@ascendo/reporter';

import type { Pin } from '#run/pin/file.ts';
import { observationsOf } from '#run/pin/observed.ts';
import { VersionCollector } from '#run/stale.ts';

import { casesOf, comparePin } from './compare.ts';

export type { Pin } from '#run/pin/file.ts';

interface Comparison {
	readonly shared: PlannedInputs;
	readonly finished: readonly FinishedRun[];
	readonly compared: readonly ComparedCaseSummary[];
	readonly pinned: Pin | undefined;
}

/** Record the inputs of every report even when there is no current Pin. */
export function compareWithPin({ shared, finished, compared, pinned }: Comparison) {
	const inputs = {
		...shared,
		versions: versionsOf(finished),
		observed: observationsOf(shared, finished),
	} satisfies PinInputs;

	if (typeof pinned === 'undefined') return { inputs };

	const pin = comparePin(pinned, inputs, casesOf(inputs.definitions, compared));
	return { inputs, pin };
}

/** The harness versions behind the counted runs of each condition, which a pin holds. */
function versionsOf(runs: Iterable<FinishedRun>) {
	const collectors = { baseline: new VersionCollector(), plugin: new VersionCollector() };
	for (const { status, condition, versions } of runs) {
		if (isCounted(status)) collectors[condition].add(versions);
	}
	return {
		baseline: collectors.baseline.collect(),
		plugin: collectors.plugin.collect(),
	};
}
