import type { Writable } from 'type-fest';

import { difference, rate, type PassCount } from './comparisons.ts';
import { type Condition, CONDITIONS } from './condition.ts';
import { triggerName } from './invoked.ts';
import type { PinComparison } from './pin/index.ts';
import { DECISIONS, type Decision, type Finding, type ReportedCase } from './report.ts';
import type {
	ComparedCaseSummary,
	MeasuredSummary,
	TriggerCount,
	TriggerReading,
} from './score/index.ts';

interface GraderSample extends PassCount {
	readonly mean: number;
}

interface GraderChange {
	readonly meanChange: number;
	readonly passRateChange: number;
}

interface GraderMetrics extends Partial<GraderChange> {
	readonly baseline?: GraderSample;
	readonly plugin?: GraderSample;
}

interface Allowance extends Finding {
	readonly decision: Decision;
}

export interface GraderComparison extends GraderMetrics {
	readonly id: string;
	readonly allowance?: Allowance | { readonly decision: 'cleared'; readonly source: string };
	readonly baseline?: MeasuredSummary;
	readonly plugin?: MeasuredSummary;
	readonly pinned?: GraderMetrics;
	readonly sincePin?: Partial<Readonly<Record<Condition, GraderChange>>>;
	readonly effectChange?: GraderChange;
}

/** Match Graders within one Case. Either Condition can lack completed Runs. */
export function graderComparisons(
	entry: Pick<ReportedCase, 'id' | 'baseline' | 'plugin' | 'enforcement'>,
	pin?: Pick<PinComparison, 'graders'>,
) {
	const rows = new Map<string, Writable<GraderComparison>>();
	for (const condition of CONDITIONS) {
		for (const { id, summary } of entry[condition].graders) {
			const row = rows.getOrInsertComputed(id, () => ({ id }));
			row[condition] = summary;
		}
	}

	for (const decision of DECISIONS) {
		for (const finding of entry.enforcement[decision]) {
			const row = rows.getOrInsertComputed(finding.grader, () => ({
				id: finding.grader,
			}));
			row.allowance = { ...finding, decision };
		}
	}

	for (const { grader: id, source } of entry.enforcement.cleared) {
		const row = rows.getOrInsertComputed(id, () => ({ id }));
		row.allowance = { decision: 'cleared', source };
	}

	const { comparisons } = entry.enforcement;
	if (typeof comparisons !== 'undefined') {
		for (const { grader: id } of comparisons) rows.getOrInsertComputed(id, () => ({ id }));
	}

	const history = pin?.graders;
	const pinned = history?.[entry.id];
	if (
		typeof history !== 'undefined' &&
		Object.hasOwn(history, entry.id) &&
		typeof pinned !== 'undefined'
	) {
		for (const condition of CONDITIONS) {
			for (const { id, passes, total, runs } of pinned[condition]) {
				const row = rows.get(id);
				if (typeof row === 'undefined') continue;

				const sample = { passes, runs, mean: total / runs };
				row.pinned = { ...row.pinned, [condition]: sample };

				const change = graderChange(sample, row[condition]);
				if (typeof change !== 'undefined') {
					row.sincePin = { ...row.sincePin, [condition]: change.metrics };
				}
			}
		}
	}

	for (const row of rows.values()) {
		const current = graderChange(row.baseline, row.plugin);
		if (typeof current !== 'undefined') Object.assign(row, current.metrics);

		if (typeof row.pinned === 'undefined') continue;

		const previous = graderChange(row.pinned.baseline, row.pinned.plugin);
		if (typeof previous === 'undefined') continue;
		row.pinned = { ...row.pinned, ...previous.metrics };

		if (typeof current === 'undefined') continue;

		const { value: passRateChange } = difference(current.exact, previous.exact);
		row.effectChange = {
			passRateChange,
			meanChange: current.metrics.meanChange - previous.metrics.meanChange,
		};
	}

	return rows.values().toArray();
}

function graderChange(from: GraderSample | undefined, to: GraderSample | undefined) {
	if (typeof from === 'undefined' || typeof to === 'undefined') return;

	const before = rate(from);
	const after = rate(to);
	if (typeof before === 'undefined' || typeof after === 'undefined') return;

	const exact = difference(after, before);
	return {
		exact,
		metrics: { meanChange: to.mean - from.mean, passRateChange: exact.value },
	};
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
		const to = { passes, runs };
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

interface LabeledTrigger extends TriggerCount {
	readonly label: string;
	readonly unexpected: boolean;
}

export interface PluginReading {
	readonly source: 'Pin' | 'Current';
	readonly runs: number;
	readonly finished: number;
	readonly errors: number;
	readonly triggers: readonly LabeledTrigger[];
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
