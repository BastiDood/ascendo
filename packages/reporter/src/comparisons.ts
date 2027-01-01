import { z } from 'zod';

import { Interval } from './summaries.ts';

export type Policy = (typeof POLICIES)[number];
export const POLICIES = ['minPassRateChange', 'maxPassRateDrop', 'maxEffectDrop'] as const;

export function policyLabel(policy: Policy) {
	switch (policy) {
		case 'minPassRateChange':
			return 'Minimum Plugin Effect';
		case 'maxPassRateDrop':
			return 'Maximum Plugin Pass Rate Drop Since Pin';
		case 'maxEffectDrop':
			return 'Maximum Plugin Effect Drop Since Pin';
	}
}

export function comparisonReason(reason: ComparisonReason) {
	switch (reason) {
		case 'uncertain-plugin':
			return 'Unresolved Plugin Runs could change the decision.';
		case 'uncertain-reference':
			return 'Unresolved Baseline or Pin Evidence could change the decision.';
		case 'incomplete-plugin':
			return 'There are no Plugin Runs to compare.';
		case 'incomplete-baseline':
			return 'There are no Baseline Runs to compare.';
		case 'missing-pin':
			return 'There is no current Pin.';
		case 'unmatched-case':
			return 'The Pin has no matching Case.';
		case 'missing-pinned-plugin':
			return 'The Pin has no Plugin pass rate for this Grader.';
		case 'missing-pinned-baseline':
			return 'The Pin has no Baseline pass rate for this Grader.';
		case 'unattainable':
			return 'The requirement is unattainable.';
	}
}

export type ComparisonReason = (typeof GAPS)[number] | 'unattainable';
const GAPS = [
	'uncertain-plugin',
	'uncertain-reference',
	'incomplete-plugin',
	'incomplete-baseline',
	'missing-pin',
	'unmatched-case',
	'missing-pinned-plugin',
	'missing-pinned-baseline',
] as const;

const PASS_RATE = z.strictObject({ passes: z.int(), per: z.int().positive() });
const DECLARATION = { grader: z.string(), source: z.string(), policy: z.enum(POLICIES) };
const ACTIVE = { ...DECLARATION, limit: PASS_RATE };

export type ComparisonDecision = Readonly<z.infer<typeof ComparisonDecision>>;
export const ComparisonDecision = z.discriminatedUnion('decision', [
	z.strictObject({ ...DECLARATION, limit: z.null(), decision: z.literal('cleared') }),
	z.strictObject({
		...ACTIVE,
		decision: z.literal('unresolved'),
		reason: z.enum(GAPS),
		change: Interval.exactOptional(),
	}),
	z.strictObject({ ...ACTIVE, decision: z.enum(['passed', 'failed']), change: Interval }),
	/** It failed. Not even a perfect plugin could reach the limit. */
	z.strictObject({
		...ACTIVE,
		decision: z.literal('unattainable'),
		change: Interval,
		ceiling: z.number(),
	}),
]);

export interface Requirement extends Pick<ComparisonDecision, 'grader' | 'source' | 'policy'> {
	readonly limit: ComparisonDecision['limit'];
}
