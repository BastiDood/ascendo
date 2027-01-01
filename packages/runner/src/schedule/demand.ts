import type { Condition } from '@ascendo/reporter';
import { max } from 'd3-array';

import {
	judgedCases,
	baselineVerdictOf,
	canSustainWithoutCatchUp,
	type JudgedCase,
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

interface Member extends ScheduledCase, JudgedCase {}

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
	coordination: 'independent' | 'waiting' | 'settled' = 'independent',
) {
	const changes: Partial<Record<Condition, Map<string, number>>> = {};
	let added = 0;
	const roles = Map.groupBy(judgedCases(cases, runs), ({ role }) => role);
	const canaries = roles.get('canary');
	if (typeof canaries !== 'undefined') {
		const depth = catchUpDepth(canaries, previous, minRuns);
		if (depth > 0) {
			for (const { id } of canaries) request('baseline', id, depth);
		}
	}

	// Catch-up can reopen a settled request. Independent Roles do not wait for it.
	switch (coordination) {
		case 'waiting':
			break;
		case 'settled':
			if (added === 0) advance();
			break;
		case 'independent':
			advance();
	}
	return { demand: added === 0 ? previous : { ...previous, ...changes }, added };

	function advance() {
		const baseline = changes.baseline ?? previous.baseline;
		for (const [role, members] of roles) {
			const depth = max(members, ({ id }) => previous.plugin.get(id)) ?? 0;
			let next = minRuns;
			if (depth >= minRuns) {
				if (depth >= maxRuns || !complete(members, depth, baseline)) continue;

				const { verdict } = baselineVerdictOf(role, members, minRuns);
				if (verdict !== 'INCONCLUSIVE') continue;
				next = depth + 1;
			}
			for (const { id, needsBaseline } of members) {
				request('plugin', id, next);
				if (role === 'target' || needsBaseline) request('baseline', id, next);
			}
		}
	}

	function request(condition: Condition, id: string, next: number) {
		const counts = changes[condition] ?? previous[condition];
		const before = counts.get(id) ?? 0;
		if (next <= before) return;
		changes[condition] ??= new Map(previous[condition]);
		changes[condition].set(id, next);
		added += next - before;
	}
}

/** Only a loss that the remaining Runs cannot offset needs the optional Baselines now. */
function catchUpDepth(members: readonly Member[], previous: Demand, minimum: number) {
	if (!members.some(({ subject }) => subject.some(score => score !== 1))) return 0;

	const depth = Math.max(minimum, max(members, ({ id }) => previous.plugin.get(id)) ?? 0);
	const missing = members.some(({ id, needsBaseline }) => {
		const requested = previous.baseline.get(id) ?? 0;
		return !needsBaseline && requested < depth;
	});
	return !missing || canSustainWithoutCatchUp(members, depth, previous.baseline) ? 0 : depth;
}

function complete(members: readonly JudgedCase[], depth: number, baseline: Demand['baseline']) {
	for (const { id, subject, reference } of members) {
		const required = baseline.get(id) ?? 0;
		if (subject.length < depth || reference.length < required) return false;
	}
	return true;
}
