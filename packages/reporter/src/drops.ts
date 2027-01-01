import type { Writable } from 'type-fest';

import type { Condition } from './condition.ts';
import { isCounted } from './messages.ts';
import type { Role } from './role.ts';
import type { FinishedRun, InterruptedRun, PinComparison } from './schema.ts';
import type { ComparedCaseSummary, ConditionSummary } from './summaries.ts';

/** The scores of one Attempt in both Conditions. Null for a Blocked Run of a Canary. */
export interface ScorePair {
	readonly attempt: number;
	readonly baseline: number | null;
	readonly plugin: number | null;
}

interface Fall {
	/** The mean score that the Case fell from. */
	readonly from: number;
	readonly change: number;
}

interface BaselineFall extends Fall {
	/** The Attempts that both Conditions ran. */
	readonly pairs: readonly ScorePair[];
	/** The Case was reliable without the Plugin and lost at least half of its score again and again. */
	readonly isRepeated: boolean;
}

/** How many of the finished Attempts got to the message of the Case. */
export type Reached = Readonly<Pick<ConditionSummary, 'completed' | 'finished'>>;

/** A Case whose mean score with the Plugin lies below the Baseline Condition, the Pin, or both. */
export interface ScoreDrop {
	readonly id: string;
	/** The mean score with the Plugin. */
	readonly to: number;
	readonly bounded?: true;
	readonly baseline?: BaselineFall;
	readonly pin?: Fall;
	readonly reached: Readonly<Record<Condition, Reached>>;
}

/** A Case passes reliably without the Plugin when its Baseline mean reaches this. */
const RELIABLE = 0.9;
const LARGE_LOSS = 0.5;
const REPEATED = 3;

/** A Run with what its score pairs need. */
type PairedRun =
	| Pick<InterruptedRun, 'case' | 'condition' | 'attempt' | 'status'>
	| Pick<FinishedRun, 'case' | 'condition' | 'attempt' | 'status' | 'score' | 'scoreUpper'>;

interface DropReport {
	readonly cases: readonly ComparedCaseSummary[];
	readonly runs: Iterable<PairedRun>;
	readonly pin?: Pick<PinComparison, 'cases'>;
}

/** The observed drops of the mean score. They change no Verdict. Repeated losses come before large ones. */
export function scoreDrops({ cases, runs, pin }: DropReport) {
	const byCase = Map.groupBy(runs, ({ case: id }) => id);
	const drops: ScoreDrop[] = [];
	for (const { id, role, baseline, plugin } of cases) {
		const { mean: observed, totalUpper, runs } = plugin.summary;
		const to = typeof totalUpper === 'undefined' ? observed : totalUpper / runs;
		if (typeof to === 'undefined') continue;

		const drop: Writable<ScoreDrop> = {
			id,
			to,
			reached: { baseline: baseline.summary, plugin: plugin.summary },
		};
		const { mean: from } = baseline.summary;
		if (typeof from !== 'undefined' && to < from) {
			drop.baseline = baselineFall(from, to, pairsOf(byCase.get(id) ?? [], role));
		}

		const pinned = pin?.cases[id];
		// The pinned Runs alone say nothing new about the Pin.
		if (typeof pinned !== 'undefined' && pinned.runs > 0 && pinned.fresh.plugin > 0) {
			const mean = pinned.total / pinned.runs;
			if (to < mean) drop.pin = { from: mean, change: to - mean };
		}

		if (!('baseline' in drop || 'pin' in drop)) continue;
		if (
			typeof totalUpper === 'number' ||
			('baseline' in drop && typeof baseline.summary.totalUpper === 'number') ||
			('pin' in drop && typeof pinned?.totalUpper === 'number')
		) {
			drop.bounded = true;
		}
		drops.push(drop);
	}
	return drops.sort((a, b) => {
		const repeated = Number(isRepeated(b)) - Number(isRepeated(a));
		return repeated === 0 ? largestFall(a) - largestFall(b) : repeated;
	});
}

/** Whether the Case lost much again and again although it was reliable. */
export function isRepeated({ baseline }: Pick<ScoreDrop, 'baseline'>) {
	return baseline?.isRepeated === true;
}

function largestFall({ baseline, pin }: Pick<ScoreDrop, 'baseline' | 'pin'>) {
	return Math.min(baseline?.change ?? 0, pin?.change ?? 0);
}

function baselineFall(from: number, to: number, pairs: readonly ScorePair[]) {
	const { length: losses } = pairs.filter(
		({ baseline, plugin }) =>
			baseline !== null && plugin !== null && baseline - plugin >= LARGE_LOSS,
	);
	return {
		from,
		change: to - from,
		pairs,
		isRepeated: from >= RELIABLE && losses >= REPEATED,
	} satisfies BaselineFall;
}

function pairsOf(runs: Iterable<PairedRun>, role: Role) {
	const attempts = new Map<number, Partial<Record<Condition, number | null>>>();
	for (const run of runs) {
		switch (run.status) {
			case 'completed':
			case 'blocked': {
				const scores = attempts.getOrInsertComputed(run.attempt, () => ({}));
				const score =
					run.condition === 'plugin' ? (run.scoreUpper ?? run.score) : run.score;
				scores[run.condition] = isCounted(run.status, role) ? score : null;
				break;
			}
			case 'errored':
			case 'interrupted':
				break;
		}
	}

	const pairs: ScorePair[] = [];
	for (const [attempt, { baseline, plugin }] of attempts) {
		if (typeof baseline !== 'undefined' && typeof plugin !== 'undefined') {
			pairs.push({ attempt, baseline, plugin });
		}
	}
	return pairs;
}
