import { z } from 'zod';

import { ROLES } from './role.ts';

export const Count = z.int().nonnegative();
export const Probability = z.number().min(0).max(1);
export type Interval = Readonly<z.infer<typeof Interval>>;
export const Interval = z.strictObject({ lower: z.number(), upper: z.number() });

const TriggerKind = z.enum(['skill', 'agent', 'file']);

export type Trigger = Readonly<z.infer<typeof Trigger>>;
export const Trigger = z.strictObject({
	plugin: z.string(),
	kind: TriggerKind,
	name: z.string(),
});

export type TriggerCount = Readonly<z.infer<typeof TriggerCount>>;
const TriggerCount = z.strictObject({
	...Trigger.shape,
	fired: Count,
	firedMean: Probability.exactOptional(),
	skippedMean: Probability.exactOptional(),
});

export type TriggerReading = Readonly<z.infer<typeof TriggerReading>>;
export const TriggerReading = z.strictObject({
	/** The Completed Runs. No other Run received the message of the Case. */
	runs: Count,
	/** The kinds that the prompt declares. Triggers of any other kind are neither expected nor unexpected. */
	checked: z.array(TriggerKind).readonly(),
	expected: z.array(TriggerCount).readonly(),
	unexpected: z.array(TriggerCount).readonly(),
});

const Reliability = {
	mean: Probability.exactOptional(),
	passAtK: z.array(Probability).readonly(),
	passHatK: z.array(Probability).readonly(),
};

export type Summary = Readonly<z.infer<typeof Summary>>;
const Summary = z.strictObject({
	...Reliability,
	runs: Count,
	passes: Count,
	total: z.number().nonnegative(),
});

export type SuiteSummary = Readonly<z.infer<typeof SuiteSummary>>;
const SuiteSummary = z.strictObject({
	...Reliability,
	cases: Count,
	excluded: z.array(z.string()).readonly(),
});

export type RoleSummary = Readonly<z.infer<typeof RoleSummary>>;
const RoleSummary = z.strictObject({
	role: z.enum(ROLES),
	plugin: SuiteSummary,
});

export type ComparedRoleSummary = Readonly<z.infer<typeof ComparedRoleSummary>>;
export const ComparedRoleSummary = z.strictObject({
	...RoleSummary.shape,
	baseline: SuiteSummary,
});

type Totals = z.infer<typeof Totals>;
export const Totals = z.strictObject({
	runs: Count,
	total: z.number().nonnegative(),
	totalUpper: z.number().nonnegative().exactOptional(),
});

export type ConditionSummary = Readonly<z.infer<typeof ConditionSummary>>;
const ConditionSummary = z
	.strictObject({
		...Totals.shape,
		...Summary.shape,
		/** Every Run that ended. The errored ones are neither completed nor blocked. */
		finished: Count,
		completed: Count,
		blocked: Count,
		interval: Interval.exactOptional(),
	})
	.transform(parseTotals);

export function parseTotals<T extends Totals>(value: T, { issues }: z.RefinementCtx) {
	const upper = value.totalUpper ?? value.total;
	if (value.total <= upper && upper <= value.runs) return value;
	issues.push({
		code: 'custom',
		path: ['total'],
		message: 'Invalid score bounds for counted Runs.',
		input: value.total,
	});
	return z.NEVER;
}

export type MeasuredSummary = Readonly<z.infer<typeof MeasuredSummary>>;
const MeasuredSummary = z.strictObject({
	...Summary.shape,
	runs: z.int().positive(),
	mean: Probability,
});

export type GraderSummary = Readonly<z.infer<typeof GRADER_SUMMARY>>;
const GRADER_SUMMARY = z.strictObject({
	id: z.string(),
	summary: MeasuredSummary,
	unavailable: Count.exactOptional(),
});

export type ConditionResult = Readonly<z.infer<typeof ConditionResult>>;
const ConditionResult = z.strictObject({
	summary: ConditionSummary,
	graders: z.array(GRADER_SUMMARY).readonly(),
});

export type Flag = Readonly<z.infer<typeof Flag>>;
/** Every Run of the Target passed in both Conditions. The Plugin has no room to improve it. */
const Flag = z.strictObject({ kind: z.literal('SATURATED') });

export type CaseSummary = Readonly<z.infer<typeof CaseSummary>>;
const CaseSummary = z.strictObject({
	id: z.string(),
	role: z.enum(ROLES),
	plugin: ConditionResult,
	triggers: TriggerReading,
	flags: z.array(Flag).readonly(),
});

export type ComparedCaseSummary = Readonly<z.infer<typeof ComparedCaseSummary>>;
export const ComparedCaseSummary = z.strictObject({
	...CaseSummary.shape,
	baseline: ConditionResult,
	difference: z.number().exactOptional(),
});

export type Verdict = (typeof VERDICTS)[number];
export const VERDICTS = ['IMPROVED', 'SUSTAINED', 'REGRESSED', 'INCONCLUSIVE'] as const;

export type RoleMeasurement = Readonly<z.infer<typeof RoleMeasurement>>;
/** What the Attempts of a Verdict measured. */
const RoleMeasurement = z.strictObject({
	/** Absent when no Run received its message. */
	subjectMean: Probability.exactOptional(),
	/** Absent when a Case has no Run on this side. A Canary needs no Baseline while it passes. */
	referenceMean: Probability.exactOptional(),
	/** Absent without one of the means. */
	estimate: z.number().exactOptional(),
	/** Every mean change that the evidence does not rule out. */
	interval: Interval,
});

const JUDGED = {
	margin: z.number(),
	role: z.enum(ROLES),
	cases: Count,
	/** All complete Attempts of each Case used by the Verdict. */
	attempts: Count,
	/** Absent without an Attempt. */
	measured: RoleMeasurement.exactOptional(),
	verdict: z.enum(VERDICTS),
};

export type RoleVerdict = Readonly<z.infer<typeof RoleVerdict>>;
/** The Verdict of a Role against the Baseline Condition. */
export const RoleVerdict = z.strictObject({
	...JUDGED,
	test: z.enum(['superiority', 'non-inferiority']),
	/** At least one requested Run of the Role did not finish. */
	interrupted: z.literal(true).exactOptional(),
	/** Even a perfect Plugin cannot prove its claim at the configured limit with these Baselines. */
	insufficientCases: z.literal(true).exactOptional(),
	/** A Canary regressed. Its loss is still proven to be below the margin. */
	withinMargin: z.literal(true).exactOptional(),
});

export type PinVerdict = Readonly<z.infer<typeof PinVerdict>>;
/** The Verdict of a Role in one Condition against the pinned Runs of that Condition. */
export const PinVerdict = z.strictObject({
	...JUDGED,
	test: z.literal('non-regression'),
	/** The Cases that have fewer new Attempts since the Pin than the Verdict reads. */
	excluded: z.array(z.string()).readonly(),
});
