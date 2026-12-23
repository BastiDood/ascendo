import { z } from 'zod';

import { Interval } from './summaries.ts';

export const POLICIES = ['minPassRateChange', 'maxPassRateDrop', 'maxEffectDrop'] as const;
export type Policy = (typeof POLICIES)[number];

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
		case 'uncertain':
			return 'Unresolved Runs Could Change the Decision';
		case 'incomplete-plugin':
			return 'Incomplete Plugin Runs';
		case 'incomplete-baseline':
			return 'Incomplete Baseline Runs';
		case 'missing-pin':
			return 'No Current Pin';
		case 'unmatched-case':
			return 'No Matching Case in Pin';
		case 'missing-pinned-plugin':
			return 'Missing Pinned Plugin Pass Rate';
		case 'missing-pinned-baseline':
			return 'Missing Pinned Baseline Pass Rate';
		case 'unattainable':
			return 'Unattainable';
	}
}

const GAPS = [
	'uncertain',
	'incomplete-plugin',
	'incomplete-baseline',
	'missing-pin',
	'unmatched-case',
	'missing-pinned-plugin',
	'missing-pinned-baseline',
] as const;
export type ComparisonReason = (typeof GAPS)[number] | 'unattainable';

const PASS_RATE = z.strictObject({ passes: z.int(), per: z.int().positive() });
const DECLARATION = { grader: z.string(), source: z.string(), policy: z.enum(POLICIES) };
const ACTIVE = { ...DECLARATION, limit: PASS_RATE };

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
export type ComparisonDecision = Readonly<z.infer<typeof ComparisonDecision>>;

export interface Requirement extends Pick<ComparisonDecision, 'grader' | 'source' | 'policy'> {
	readonly limit: ComparisonDecision['limit'];
}
