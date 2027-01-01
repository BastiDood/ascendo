import type { Merge, Writable } from 'type-fest';

import { CONDITIONS, type Condition } from './condition.ts';
import { triggerName } from './labels.ts';
import { difference, rate, type PassCount } from './rates.ts';
import {
	DECISIONS,
	type Decision,
	type Declaration,
	type Finding,
	type ReportedCase,
	type PinComparison,
} from './schema.ts';
import type {
	ComparedCaseSummary,
	ConditionSummary,
	MeasuredSummary,
	TriggerCount,
	TriggerReading,
} from './summaries.ts';

interface GraderSample extends PassCount {
	readonly mean: number;
	readonly unavailable?: number;
}

export interface GraderChange {
	readonly meanChange?: number;
	readonly passRateChange: number;
}

interface EffectChange extends GraderChange {
	/** The pinned Plugin Effect. */
	readonly from: GraderChange;
	/** The current Plugin Effect. */
	readonly to: GraderChange;
}

interface GraderMetrics {
	readonly baseline?: GraderSample;
	readonly plugin?: GraderSample;
	/** The Plugin Effect. Absent unless both Conditions have a sample. */
	readonly change?: GraderChange;
}

interface Cleared extends Declaration {
	readonly decision: 'cleared';
}
interface Decided {
	readonly decision: Decision;
}
type Allowance = Merge<Finding, Decided> | Cleared;

interface MeasuredGrader extends MeasuredSummary {
	readonly unavailable?: number;
}

export interface GraderComparison extends GraderMetrics {
	readonly id: string;
	readonly allowances: readonly Allowance[];
	readonly baseline?: MeasuredGrader;
	readonly plugin?: MeasuredGrader;
	readonly pinned?: GraderMetrics;
	/**
	 * The current samples as a comparison with the Pin reads them. A Condition without a new Run did
	 * not change. Its pinned sample takes the place.
	 */
	readonly compared?: GraderMetrics;
	readonly sincePin?: Partial<Readonly<Record<Condition, GraderChange>>>;
	readonly effectChange?: EffectChange;
}

interface ComparisonBuilder extends Writable<GraderComparison> {
	readonly allowances: Allowance[];
}

/** Match Graders within one Case. Either Condition can lack Counted Runs. */
export function graderComparisons(
	entry: Pick<ReportedCase, 'id' | 'baseline' | 'plugin' | 'enforcement'>,
	pin?: Pick<PinComparison, 'graders' | 'cases'>,
) {
	const rows = new Map<string, ComparisonBuilder>();
	for (const condition of CONDITIONS) {
		for (const { id, summary, ...counts } of entry[condition].graders) {
			const row = rows.getOrInsertComputed(id, () => ({ id, allowances: [] }));
			row[condition] = { ...summary, ...counts };
		}
	}

	for (const decision of DECISIONS) {
		for (const finding of entry.enforcement[decision]) {
			const { allowances } = rows.getOrInsertComputed(finding.grader, id => ({
				id,
				allowances: [],
			}));
			allowances.push({ ...finding, decision });
		}
	}

	for (const declaration of entry.enforcement.cleared) {
		const { allowances } = rows.getOrInsertComputed(declaration.grader, id => ({
			id,
			allowances: [],
		}));
		allowances.push({ ...declaration, decision: 'cleared' });
	}

	for (const { grader } of entry.enforcement.comparisons) {
		rows.getOrInsertComputed(grader, id => ({ id, allowances: [] }));
	}

	const { graders: history = {} } = pin ?? {};
	const pinned = history[entry.id];
	if (Object.hasOwn(history, entry.id) && typeof pinned !== 'undefined') {
		for (const condition of CONDITIONS) {
			for (const { id, passes, total, runs, unavailable } of pinned[condition]) {
				const row = rows.get(id);
				if (typeof row === 'undefined') continue;

				const sample: Writable<GraderSample> = { passes, runs, mean: total / runs };
				if (typeof unavailable !== 'undefined') sample.unavailable = unavailable;
				row.pinned = { ...row.pinned, [condition]: sample };

				const isHeld = pin?.cases[entry.id]?.fresh[condition] === 0;
				const current = row[condition];
				if (typeof current === 'undefined') continue;

				const compared = isHeld ? sample : current;
				row.compared = { ...row.compared, [condition]: compared };
				const change = graderChange(sample, compared);
				if (typeof change !== 'undefined') {
					row.sincePin = { ...row.sincePin, [condition]: change.metrics };
				}
			}
		}
	}

	for (const row of rows.values()) {
		const current = graderChange(row.baseline, row.plugin);
		if (typeof current !== 'undefined') row.change = current.metrics;

		if (typeof row.pinned === 'undefined') continue;

		const previous = graderChange(row.pinned.baseline, row.pinned.plugin);
		if (typeof previous === 'undefined') continue;
		row.pinned = { ...row.pinned, change: previous.metrics };

		const { baseline, plugin } = row.compared ?? {};
		const compared = graderChange(baseline, plugin);
		if (typeof compared === 'undefined') continue;

		row.compared = { ...row.compared, change: compared.metrics };
		const { value: passRateChange } = difference(compared.exact, previous.exact);
		const effect: Writable<EffectChange> = {
			from: previous.metrics,
			to: compared.metrics,
			passRateChange,
		};
		if (
			typeof compared.metrics.meanChange === 'number' &&
			typeof previous.metrics.meanChange === 'number'
		) {
			effect.meanChange = compared.metrics.meanChange - previous.metrics.meanChange;
		}
		row.effectChange = effect;
	}

	return rows.values().toArray();
}

function graderChange(from: GraderSample | undefined, to: GraderSample | undefined) {
	if (typeof from === 'undefined' || typeof to === 'undefined') return;

	const exact = difference(rate(to), rate(from));
	const metrics: Writable<GraderChange> = { passRateChange: exact.value };
	const { unavailable: before = 0 } = from;
	const { unavailable: after = 0 } = to;
	if (before === 0 && after === 0) metrics.meanChange = to.mean - from.mean;
	return { exact, metrics };
}

interface LabeledTrigger extends TriggerCount {
	readonly label: string;
	readonly unexpected: boolean;
}

export interface PluginReading {
	readonly source: 'Pin' | 'Current';
	/** The Completed Runs that could fire a Trigger. */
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
				// Every Run of a Pin finished without an error.
				{ finished: pinned.runs, completed: pinned.runs, blocked: 0 },
				pinned.details.triggers,
			),
		);
	}
	return rows.some(({ errors, triggers }) => errors > 0 || triggers.length > 0) ? rows : [];
}

function reading(
	source: PluginReading['source'],
	{ finished, completed, blocked }: Pick<ConditionSummary, 'finished' | 'completed' | 'blocked'>,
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
	return {
		source,
		runs: counts.runs,
		finished,
		errors: finished - completed - blocked,
		triggers,
	} satisfies PluginReading;
}
