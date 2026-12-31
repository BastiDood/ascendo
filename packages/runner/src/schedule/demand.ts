import type { Condition } from '@ascendo/reporter';
import { max } from 'd3-array';

import {
	byRole,
	judgedCases,
	baselineVerdictOf,
	type ScheduledCase,
	type ReadRun,
} from '#score/index.ts';

import type { AttemptLimits } from './limits.ts';

export type { ScheduledCase };

/**
 * Requested Attempts by Case ID and Condition. Completed Attempts count toward the request.
 * Every Case of a Role has the same Plugin count. Baseline counts can differ among Canaries.
 */
export type Demand = Readonly<Record<Condition, ReadonlyMap<string, number>>>;

export const NOTHING_ASKED: Demand = {
	baseline: new Map<string, number>(),
	plugin: new Map<string, number>(),
};

/**
 * Each Role requests its minimum up front. A loss of credit can add Baselines while
 * other Conversations finish. Only a complete request can increase the depth.
 */
export function demandOf(
	cases: readonly ScheduledCase[],
	runs: Iterable<ReadRun>,
	{ minRuns, maxRuns }: AttemptLimits,
	previous: Demand,
) {
	const demand = { baseline: new Map(previous.baseline), plugin: new Map(previous.plugin) };
	let added = 0;

	for (const [role, members] of byRole(judgedCases(cases, runs))) {
		const compare =
			role === 'target' ||
			members.some(({ subject }) => subject.some(score => score === null || score < 1));
		const depth = max(members, ({ id }) => previous.plugin.get(id)) ?? 0;
		let next = Math.max(depth, minRuns);
		if (depth >= minRuns && depth < maxRuns) {
			// A requested Baseline can settle even a perfect Canary. Wait for it before
			// spending another Attempt. A skipped Baseline needs no such wait.
			const complete = members.every(({ id, subject, reference }) => {
				const required = compare ? depth : (previous.baseline.get(id) ?? 0);
				return subject.length >= depth && reference.length >= required;
			});
			if (complete) {
				const { verdict } = baselineVerdictOf(role, members, minRuns);
				if (verdict === 'INCONCLUSIVE') ++next;
			}
		}
		for (const { id, needsBaseline } of members) {
			request(demand.plugin, id, next);
			if (compare || needsBaseline) request(demand.baseline, id, next);
		}
	}
	return { demand, added };

	function request(counts: Map<string, number>, id: string, next: number) {
		const before = counts.get(id) ?? 0;
		added += next - before;
		counts.set(id, next);
	}
}
