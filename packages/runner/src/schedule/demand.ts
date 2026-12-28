import { CONDITIONS, type Condition, type Role } from '@ascendo/reporter';
import { min } from 'd3-array';

import {
	byRole,
	judgedCases,
	verdictWithin,
	type JudgedCase,
	type ReadCase,
	type ReadRun,
} from '#score/index.ts';

/** The Attempts of one Case in each Condition. */
export type AttemptCounts = Readonly<Record<Condition, number>>;

/** A Case that the Invocation evaluates. */
export interface ScheduledCase extends ReadCase {
	/** One of its Grader requirements reads the Baseline Condition. Each Plugin Run then needs one beside it. */
	readonly needsBaseline: boolean;
}

/** The Attempts that each Case needs by its ID in each Condition. Those that ran already count too. */
export type Demand = Readonly<Record<Condition, ReadonlyMap<string, number>>>;

export const NOTHING_ASKED: Demand = {
	baseline: new Map<string, number>(),
	plugin: new Map<string, number>(),
};

const NOTHING: AttemptCounts = { baseline: 0, plugin: 0 };

/**
 * What the Runs so far still leave open. Each undecided Role asks for one more Attempt of all its Cases.
 * It never asks for more than `limit`. A Role with its Verdict asks for nothing more. No Case gets fewer
 * Attempts than the last demand gave it. A Run could otherwise leave the report after someone paid for it.
 */
export function demandOf(
	cases: readonly ScheduledCase[],
	runs: Iterable<ReadRun>,
	limit: number,
	{ baseline, plugin }: Demand,
) {
	const demand = { baseline: new Map(baseline), plugin: new Map(plugin) } satisfies Demand;
	const wanted = new Map<Role, AttemptCounts>();
	for (const [role, members] of byRole(judgedCases(cases, runs))) {
		wanted.set(role, nextAttempts(role, members, limit));
	}

	for (const { id, role, needsBaseline } of cases) {
		const { plugin: nextPlugin, baseline: nextBaseline } = wanted.get(role) ?? NOTHING;
		const knownPlugin = demand.plugin.get(id) ?? 0;
		const knownBaseline = demand.baseline.get(id) ?? 0;
		const plugin = Math.max(knownPlugin, nextPlugin);
		const baseline = Math.max(knownBaseline, nextBaseline, needsBaseline ? plugin : 0);
		if (plugin > 0) demand.plugin.set(id, plugin);
		if (baseline > 0) demand.baseline.set(id, baseline);
	}
	return demand satisfies Demand;
}

/**
 * The Attempts that the Verdict of a Role asks for next. Every Case of the Role gets the same number.
 */
function nextAttempts(role: Role, members: readonly JudgedCase[], limit: number): AttemptCounts {
	const plugin = min(members, ({ subject }) => subject.length) ?? 0;
	const baseline = min(members, ({ reference }) => reference.length) ?? 0;
	const compared = firstCompared(role, members);
	// The Verdict cannot read an Attempt whose Baseline is still missing.
	const depth = Math.min(plugin, baseline >= compared ? baseline : compared - 1);
	const { verdict } = verdictWithin(role, members, depth);
	if (verdict !== 'INCONCLUSIVE' || depth === limit) return NOTHING;

	const next = depth + 1;
	return { plugin: next, baseline: next >= compared ? next : 0 };
}

const NEVER = Number.POSITIVE_INFINITY;

/**
 * The first Attempt that needs a Baseline. A Canary passes without the Plugin. Until one of its Role
 * loses credit, a perfect Baseline is the worst case for the Plugin. Its Runs could then only confirm
 * the Verdict.
 */
function firstCompared(role: Role, members: readonly JudgedCase[]) {
	switch (role) {
		case 'target':
			return 1;
		case 'canary':
			return (
				min(members, ({ subject }) => {
					const index = subject.findIndex(reading => reading === null || reading < 1);
					return index === -1 ? NEVER : index + 1;
				}) ?? NEVER
			);
	}
}

/** Whether `next` asks for a Run that `last` did not. */
export function asksForMore(next: Demand, last: Demand) {
	return CONDITIONS.some(condition =>
		next[condition].entries().some(([id, count]) => {
			const known = last[condition].get(id) ?? 0;
			return count > known;
		}),
	);
}
