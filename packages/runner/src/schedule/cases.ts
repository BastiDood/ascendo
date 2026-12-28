import { POLICIES, type Policy } from '@ascendo/reporter';

import { conversationOf, gradersOf, type Case, type CaseGraders } from '#suite/discover/index.ts';

import type { ScheduledCase } from './demand.ts';

/** What the schedule reads of each Case. */
export function scheduledCases(cases: readonly Case[]) {
	return cases.map((evalCase): ScheduledCase => {
		const [{ id: root }] = conversationOf(evalCase);
		const { id, role } = evalCase;
		return { id, root, role, needsBaseline: comparesBaseline(evalCase) };
	});
}

/**
 * Whether a Grader requirement of the Case reads the Baseline Condition. A Canary that passes would
 * otherwise never run it.
 */
export function comparesBaseline(graders: CaseGraders) {
	return gradersOf(graders).some(({ settings: { comparisons } }) =>
		POLICIES.some(
			policy => readsBaseline(policy) && typeof comparisons[policy]?.limit?.per === 'number',
		),
	);
}

function readsBaseline(policy: Policy) {
	switch (policy) {
		case 'minPassRateChange':
		case 'maxEffectDrop':
			return true;
		case 'maxPassRateDrop':
			return false;
	}
}
