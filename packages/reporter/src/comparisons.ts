import { z } from 'zod';

export const POLICIES = ['minPassRateChange', 'maxPassRateDrop', 'maxEffectDrop'] as const;
export type Policy = (typeof POLICIES)[number];

export const POLICY_LABELS = {
	minPassRateChange: 'Minimum Plugin Effect',
	maxPassRateDrop: 'Maximum Plugin Pass Rate Drop Since Pin',
	maxEffectDrop: 'Maximum Plugin Effect Drop Since Pin',
} as const satisfies Record<Policy, string>;

export const COMPARISON_REASONS = {
	'incomplete-plugin': 'Incomplete Plugin Runs',
	'incomplete-baseline': 'Incomplete Baseline Runs',
	'missing-pin': 'No Current Pin',
	'unmatched-case': 'No Matching Case in Pin',
	'missing-pinned-plugin': 'Missing Pinned Plugin Pass Rate',
	'missing-pinned-baseline': 'Missing Pinned Baseline Pass Rate',
	unattainable: 'Unattainable',
} as const;

const GAPS = [
	'incomplete-plugin',
	'incomplete-baseline',
	'missing-pin',
	'unmatched-case',
	'missing-pinned-plugin',
	'missing-pinned-baseline',
] as const satisfies readonly (keyof typeof COMPARISON_REASONS)[];

const PassRate = z.strictObject({ passes: z.int(), per: z.int().positive() });
const declaration = { grader: z.string(), source: z.string(), policy: z.enum(POLICIES) };
const active = { ...declaration, limit: PassRate };

export const ComparisonDecision = z.union([
	z.strictObject({
		...declaration,
		limit: z.null(),
		decision: z.literal('cleared'),
		reason: z.never().exactOptional(),
		change: z.never().exactOptional(),
	}),
	z.strictObject({
		...active,
		decision: z.literal('unresolved'),
		reason: z.enum(GAPS),
		change: z.never().exactOptional(),
	}),
	z.strictObject({
		...active,
		decision: z.enum(['passed', 'failed']),
		change: z.number(),
		reason: z.never().exactOptional(),
	}),
	z.strictObject({
		...active,
		decision: z.literal('failed'),
		change: z.number(),
		ceiling: z.number(),
		reason: z.literal('unattainable'),
	}),
]);
export type ComparisonDecision = Readonly<z.infer<typeof ComparisonDecision>>;

export interface Requirement extends Pick<ComparisonDecision, 'grader' | 'source' | 'policy'> {
	readonly limit: ComparisonDecision['limit'];
}
