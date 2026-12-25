import { z } from 'zod';

import { ROLES } from './role.ts';

export const Count = z.int().nonnegative();
export const Probability = z.number().min(0).max(1);
export type Interval = Readonly<z.infer<typeof Interval>>;
export const Interval = z.strictObject({ lower: z.number(), upper: z.number() });

const TriggerKind = z.enum(['skill', 'agent']);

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
	/** The kinds that the prompt declares. Triggers of any other kind are neither expected nor unexpected. */
	checked: z.array(TriggerKind).readonly(),
	expected: z.array(TriggerCount).readonly(),
	unexpected: z.array(TriggerCount).readonly(),
});

export type TurnSummary = Readonly<z.infer<typeof TurnSummary>>;
export const TurnSummary = z.strictObject({
	/** The Turn as `<conversation>/<turn>`. */
	id: z.string(),
	/** The Turn before it. */
	after: z.string().exactOptional(),
	/** The selected Cases that continue it at any depth. */
	cases: z.array(z.string()).readonly(),
	/** The distinct Recordings of the Plugin Condition that these Cases reached. */
	recordings: Count,
	triggers: TriggerReading,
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

export type ConditionSummary = Readonly<z.infer<typeof ConditionSummary>>;
const ConditionSummary = z.strictObject({
	...Summary.shape,
	finished: Count,
	interval: Interval.exactOptional(),
});

export type MeasuredSummary = Readonly<z.infer<typeof MeasuredSummary>>;
const MeasuredSummary = z.strictObject({ ...Summary.shape, mean: Probability });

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

export type Flag = z.infer<typeof Flags>;
const Flags = z.enum(['SATURATED']);

export type CaseSummary = Readonly<z.infer<typeof CaseSummary>>;
const CaseSummary = z.strictObject({
	id: z.string(),
	role: z.enum(ROLES),
	plugin: ConditionResult,
	triggers: TriggerReading,
	flags: z.array(Flags).readonly(),
});

export type ComparedCaseSummary = Readonly<z.infer<typeof ComparedCaseSummary>>;
export const ComparedCaseSummary = z.strictObject({
	...CaseSummary.shape,
	baseline: ConditionResult,
	difference: z.number().exactOptional(),
});

export type Verdict = (typeof VERDICTS)[number];
export const VERDICTS = ['IMPROVED', 'SUSTAINED', 'REGRESSED', 'INCONCLUSIVE'] as const;

export type RoleVerdict = Readonly<z.infer<typeof RoleVerdict>>;
export const RoleVerdict = z.strictObject({
	test: z.enum(['superiority', 'non-inferiority', 'non-regression']),
	margin: z.number(),
	role: z.enum(ROLES),
	cases: Count,
	recordings: z.strictObject({ cases: Count, roots: Count, largest: Count }).exactOptional(),
	excluded: z.array(z.string()).readonly(),
	subjectMean: Probability.exactOptional(),
	referenceMean: Probability.exactOptional(),
	estimate: z.number().exactOptional(),
	interval: Interval.exactOptional(),
	verdict: z.enum(VERDICTS),
	detectable: z.number().nonnegative().exactOptional(),
});

export type WaveStop = Readonly<z.infer<typeof WaveStop>>;
const WaveStop = z.discriminatedUnion('reason', [
	z.strictObject({ runs: Count, reason: z.literal('reached') }),
	z.strictObject({ runs: Count, reason: z.literal('fell-short'), needed: Count.exactOptional() }),
	z.strictObject({ runs: Count, reason: z.literal('max-runs'), needed: Count }),
	z.strictObject({ runs: Count, reason: z.literal('needs-cases') }),
]);

export type SizingReason = WaveStop['reason'];

export type SizedVerdict = Readonly<z.infer<typeof SizedVerdict>>;
export const SizedVerdict = z.strictObject({
	...RoleVerdict.shape,
	waves: WaveStop.exactOptional(),
});

export type Sizing = Readonly<z.infer<typeof Sizing>>;
export const Sizing = z.strictObject({
	firstWave: z.int().positive(),
	maxRuns: z.int().positive(),
	target: Probability,
});
