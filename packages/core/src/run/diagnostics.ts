import type { Writable } from 'type-fest';

import { CONDITIONS } from './condition.ts';
import { triggerName } from './invoked.ts';
import type { PinComparison } from './pin/index.ts';
import type {
	ComparedCaseSummary,
	MeasuredSummary,
	TriggerCount,
	TriggerReading,
} from './score/index.ts';

interface PassCount {
	readonly passes: number;
	readonly runs: number;
}

export interface GraderComparison {
	readonly id: string;
	readonly baseline?: MeasuredSummary;
	readonly plugin?: MeasuredSummary;
	readonly passRateChange?: number;
	readonly meanChange?: number;
}

/** Match Graders within one Case. Either Condition can lack completed Runs. */
export function graderComparisons(entry: ComparedCaseSummary) {
	const rows = new Map<string, Writable<GraderComparison>>();
	for (const condition of CONDITIONS) {
		for (const { id, summary } of entry[condition].graders) {
			const row = rows.getOrInsertComputed(id, () => ({ id }));
			row[condition] = summary;
		}
	}
	for (const row of rows.values()) {
		const { baseline, plugin } = row;
		if (typeof baseline === 'undefined' || typeof plugin === 'undefined') continue;
		row.meanChange = plugin.mean - baseline.mean;
		row.passRateChange = plugin.passes / plugin.runs - baseline.passes / baseline.runs;
	}
	return rows.values().toArray();
}

export interface PassDrop {
	readonly id: string;
	readonly reference: 'Baseline' | 'Pin';
	readonly from: PassCount;
	readonly to: PassCount;
	readonly change: number;
	readonly lostMajority: boolean;
}

/** Observed drops among completed Runs. Losing a passing majority takes priority over size. */
export function passDrops({
	cases,
	pin,
}: {
	readonly cases: readonly ComparedCaseSummary[];
	readonly pin?: Pick<PinComparison, 'cases'>;
}) {
	const drops: PassDrop[] = [];
	for (const { id, baseline, plugin } of cases) {
		const { passes, runs } = plugin.summary;
		if (runs === 0) continue;
		const to = { passes, runs };
		const pinned = pin?.cases[id];
		const references: [PassDrop['reference'], PassCount][] = [];
		if (typeof pinned?.details !== 'undefined') {
			references.push(['Pin', { passes: pinned.details.passes, runs: pinned.runs }]);
		}
		references.push([
			'Baseline',
			{ passes: baseline.summary.passes, runs: baseline.summary.runs },
		]);

		const rate = passes / runs;
		for (const [reference, from] of references) {
			if (from.runs === 0) continue;
			const change = rate - from.passes / from.runs;
			if (change >= 0) continue;
			const lostMajority = from.passes * 2 > from.runs && passes * 2 <= runs;
			drops.push({ id, reference, from, to, change, lostMajority });
		}
	}
	return drops.sort(({ lostMajority: a, change: first }, { lostMajority: b, change: second }) =>
		a === b ? first - second : Number(b) - Number(a),
	);
}

export interface PluginReading {
	readonly source: 'Pin' | 'Current';
	readonly runs: number;
	readonly finished: number;
	readonly errors: number;
	readonly triggers: readonly (TriggerCount & {
		readonly label: string;
		readonly unexpected: boolean;
	})[];
}

/** A Case can change its expected Triggers between the Pin and this Invocation. */
export function pluginReadings(
	{ id, triggers, plugin }: ComparedCaseSummary,
	pin?: Pick<PinComparison, 'cases'>,
) {
	const pinned = pin?.cases[id];
	const rows = [reading('Current', plugin.summary, triggers)];
	if (typeof pinned?.details !== 'undefined') {
		rows.push(
			reading(
				'Pin',
				{ runs: pinned.runs, finished: pinned.details.finished },
				pinned.details.triggers,
			),
		);
	}
	return rows.some(({ errors, triggers }) => errors > 0 || triggers.length > 0) ? rows : [];
}

function reading(
	source: PluginReading['source'],
	{ runs, finished }: Pick<PluginReading, 'runs' | 'finished'>,
	counts: TriggerReading,
) {
	const triggers: PluginReading['triggers'][number][] = [];
	for (const kind of ['expected', 'unexpected'] as const) {
		for (const trigger of counts[kind]) {
			triggers.push({
				...trigger,
				label: triggerName(trigger),
				unexpected: kind === 'unexpected',
			});
		}
	}
	return { source, runs, finished, errors: finished - runs, triggers } satisfies PluginReading;
}
