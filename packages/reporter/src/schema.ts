import type { DistributedPick, JsonValue, NonEmptyTuple, SetFieldType } from 'type-fest';
import { z } from 'zod';

import { ComparisonDecision } from './comparisons.ts';
import { CONDITIONS } from './condition.ts';
import {
	Totals,
	parseTotals,
	ComparedCaseSummary,
	ComparedRoleSummary,
	Count,
	Probability,
	PinVerdict,
	RoleVerdict,
	Trigger,
	TriggerReading,
} from './summaries.ts';

export type { Trigger };

const Strings = z.array(z.string()).readonly();
const Digests = z.record(z.string(), z.string());
const Value: z.ZodType<JsonValue> = z.json();
const SettingsValues = z.record(z.string(), z.json());

export type HarnessSettings = Readonly<z.infer<typeof HarnessSettings>>;
/** What the report gives of the settings of an Invocation. */
export const HarnessSettings = z.strictObject({
	harness: z.string(),
	runtime: z.string(),
	settings: SettingsValues,
});

export type Settings = Readonly<z.infer<typeof Settings>>;
const Settings = z.strictObject({
	concurrency: z.int().positive(),
	votes: z.int().positive(),
	/** The most Attempts of each Case in each Condition that `full` runs. */
	maxRuns: z.int().positive(),
	run: HarnessSettings,
	judge: HarnessSettings,
});

export type HarnessVersions = Readonly<z.infer<typeof HarnessVersions>>;
const HarnessVersions = z.strictObject({ run: z.string(), judge: z.string() });

export type RunVersions = Readonly<z.infer<typeof RunVersions>>;
export const RunVersions = z.strictObject({ run: Strings, judge: Strings });

export type StaleRuns = Readonly<z.infer<typeof StaleRuns>>;
const StaleRuns = z.strictObject({
	condition: z.enum(CONDITIONS),
	stale: Count,
	finished: Count,
	versions: RunVersions,
});

const VoteIdentity = {
	judge: z.string(),
	vote: z.int().positive(),
	retry: z.int().nonnegative(),
};

export type GraderFailure = Readonly<z.infer<typeof GraderFailure>>;
const GraderFailure = z.strictObject({
	case: z.string(),
	condition: z.enum(CONDITIONS),
	grader: z.string(),
	kind: z.enum(['check', 'judge']),
	reply: z.discriminatedUnion('kind', [
		z.strictObject({ kind: z.literal('run'), attempt: z.int().positive() }),
		z.strictObject({ kind: z.literal('message'), session: z.string() }),
	]),
	vote: z
		.strictObject({
			...VoteIdentity,
			reason: z.enum(['missing_result', 'session_error', 'exception']),
			outcome: z.string().exactOptional(),
			errors: Strings,
		})
		.exactOptional(),
});

export type Stop = Readonly<z.infer<typeof Stop>>;
const Stop = z.discriminatedUnion('reason', [
	z.strictObject({ reason: z.literal('interrupt') }),
	z.strictObject({
		reason: z.literal('rate_limit'),
		limit: z.string().exactOptional(),
		resetsAt: z.iso.datetime({ offset: true }).exactOptional(),
	}),
	z.strictObject({
		reason: z.literal('error'),
		message: z.string(),
		graderErrors: z.array(GraderFailure).readonly().exactOptional(),
	}),
]);

export const TokenUsage = z.strictObject({
	inputTokens: z.number(),
	outputTokens: z.number(),
	cacheReadInputTokens: z.number(),
	cacheCreationInputTokens: z.number(),
});

export type KindTotals = Readonly<z.infer<typeof KindTotals>>;
const KindTotals = z.strictObject({ ...TokenUsage.shape, costUsd: z.number().exactOptional() });

export type CostTotals = Readonly<z.infer<typeof CostTotals>>;
const CostTotals = z.strictObject({ agent: KindTotals, judge: KindTotals });

export type SessionDescription = z.infer<typeof SessionDescription>;
export const SessionDescription = z.strictObject({
	model: z.string().exactOptional(),
	outcome: z.string().exactOptional(),
	turns: z.number().exactOptional(),
	durationMs: z.number().exactOptional(),
	firstTokenMs: z.number().exactOptional(),
	contextWindow: z.number().exactOptional(),
	costUsd: z.number().exactOptional(),
	usage: z.record(z.string(), TokenUsage).exactOptional(),
	errors: z.array(z.string()),
});

export type ObservedDigests = z.infer<typeof ObservedDigests>;
export const ObservedDigests = Digests.readonly();

export type Cause = Readonly<z.infer<typeof Cause>>;
export const Cause = z.strictObject({ kind: z.enum(['call', 'output']), text: z.string() });

export type UncausedPessimization = Readonly<z.infer<typeof UncausedPessimization>>;
const UncausedPessimization = z.strictObject({
	plugin: z.string(),
	reason: z.enum(['opaque', 'executes', 'unmapped']),
});

export type CausedPessimization = Readonly<z.infer<typeof CausedPessimization>>;
const CausedPessimization = z.strictObject({
	plugin: z.string(),
	reason: z.enum(['unexplained', 'file']),
	cause: Cause,
});

export type Pessimization = Readonly<z.infer<typeof Pessimization>>;
export const Pessimization = z.discriminatedUnion('reason', [
	UncausedPessimization,
	CausedPessimization,
]);

export type PessimizationReason = Pessimization['reason'];

export type ScriptDisclosure = Readonly<z.infer<typeof ScriptDisclosure>>;
/** A session named declared scripts. */
const ScriptDisclosure = z.strictObject({
	plugin: z.string(),
	reason: z.literal('script'),
	files: Strings,
	cause: Cause,
});

/** Declared code of the plugin ran without a call, such as a hook. */
const HookDisclosure = z.strictObject({ plugin: z.string(), reason: z.literal('hooks') });

export type Disclosure = Readonly<z.infer<typeof Disclosure>>;
export const Disclosure = z.discriminatedUnion('reason', [ScriptDisclosure, HookDisclosure]);

export const VoteOutput = z
	.strictObject({
		value: z
			.boolean()
			.nullable()
			.describe(
				'Return `true` if the agent met the criteria or `false` if the agent failed them. Return `null` only if the available information cannot establish either conclusion.',
			),
		rationale: z
			.string()
			.describe(
				'Briefly explain your conclusion and cite supporting observations. If you return `null`, identify the missing information and the alternatives you checked.',
			),
	})
	.describe(
		'Your decision on whether the agent met the grading criteria and the reasons for it.',
	);

export type VoteVerdict = z.infer<typeof VoteVerdict>;
export const VoteVerdict = z.strictObject({
	...VoteOutput.shape,
	rationale: VoteOutput.shape.rationale.trim().min(1, { error: 'A Vote requires a rationale.' }),
});

const Grade = {
	zeroOnFailure: z.boolean(),
	id: z.string(),
	weight: z.number().nonnegative(),
	reused: z.boolean(),
};

type AssertionScore = z.infer<typeof AssertionScore>;
const AssertionScore = z.strictObject({
	kind: z.literal('assertion'),
	value: z.boolean().nullable(),
	rationale: z.string(),
});
type MetricScore = z.infer<typeof MetricScore>;
const MetricScore = z.strictObject({
	kind: z.literal('metric'),
	value: Probability.nullable(),
	rationale: z.string(),
});

export type CheckScore = AssertionScore | MetricScore;
export const CheckScore = { assertion: AssertionScore, metric: MetricScore } as const;

export type CheckGrade = Readonly<z.infer<typeof CheckGrade>>;
const CheckGrade = z.discriminatedUnion('kind', [
	z.strictObject({ ...Grade, ...AssertionScore.shape }),
	z.strictObject({ ...Grade, ...MetricScore.shape }),
]);

export type JudgeGrade = Readonly<z.infer<typeof JudgeGrade>>;
const JudgeGrade = z.strictObject({
	...Grade,
	kind: z.literal('judge'),
	votes: z.tuple([VoteVerdict], VoteVerdict).readonly(),
});

type BlockedGrade = Readonly<z.infer<typeof BlockedGrade>>;
const BlockedGrade = z.strictObject({
	...Grade,
	kind: z.literal('blocked'),
	rationale: z.string(),
	reused: z.literal(false),
});

export type EvaluatedGrade = CheckGrade | JudgeGrade;
const EvaluatedGrade = z.discriminatedUnion('kind', [CheckGrade, JudgeGrade]);
export type GraderOutcome = EvaluatedGrade | BlockedGrade;

const Run = { case: z.string(), condition: z.enum(CONDITIONS), attempt: z.int().positive() };

export type VoteError = Readonly<z.infer<typeof VoteError>>;
const VoteError = z.strictObject({
	...VoteIdentity,
	reason: z.enum([
		'missing_output',
		'invalid_json',
		'structured_output_retries',
		'invalid_verdict',
	]),
});

const Grades = z.array(EvaluatedGrade).readonly();
const Prerequisite = z.strictObject({
	case: z.string(),
	id: z.string(),
	index: z.int().nonnegative(),
	checks: Grades.transform((checks, { issues }) => {
		if (gateStatus(checks) === 'unavailable') return checks;
		issues.push({
			code: 'custom',
			message: 'A prerequisite must be Unavailable.',
			input: checks,
		});
		return z.NEVER;
	}),
});

/** A confirmed failure settles the premise even if another Blocking Grader lacks Evidence. */
export function gateStatus(checks: readonly EvaluatedGrade[]) {
	let unavailable = false;
	for (const check of checks) {
		const credit = creditOf(check);
		if (credit === null) unavailable = true;
		else if (credit < 1) return 'blocked';
	}
	return unavailable ? 'unavailable' : 'open';
}

/** Only a known result determines credit. */
export function creditOf(grade: GraderOutcome) {
	if (grade.kind === 'blocked') return null;

	const value = grade.kind === 'judge' ? tally(grade.votes) : grade.value;
	return value === null ? null : Number(value);
}

/** A strict majority must hold for every completion of the Unavailable Votes. A tie fails. */
export function tally(votes: readonly Pick<VoteVerdict, 'value'>[]) {
	let passes = 0;
	let unknown = 0;
	for (const { value } of votes) {
		if (value === true) ++passes;
		else if (value === null) ++unknown;
	}

	if (passes * 2 > votes.length) return true;
	return (passes + unknown) * 2 > votes.length ? null : false;
}

const Absent = z.never().exactOptional();
const Interrupted = { ...Run, status: z.literal('interrupted') };
export type InterruptedRun = Readonly<z.infer<typeof InterruptedRun>>;
const InterruptedRun = z.discriminatedUnion('reason', [
	z.strictObject({
		...Interrupted,
		reason: z.literal('stopped'),
		voteError: Absent,
		prerequisite: Absent,
	}),
	z.strictObject({
		...Interrupted,
		reason: z.literal('vote-error'),
		voteError: VoteError,
		prerequisite: Absent,
	}),
	z.strictObject({
		...Interrupted,
		reason: z.literal('prerequisite'),
		voteError: Absent,
		prerequisite: Prerequisite,
	}),
]);

export type AnsweredMessage = Readonly<z.infer<typeof AnsweredMessage>>;
/** The Session of a Run that answered the message of one Case. */
const AnsweredMessage = z.strictObject({
	/** The Case that owns the message. */
	case: z.string(),
	/** The ID of the Session. */
	id: z.string(),
	/** The grades of the Graders with `blockOnFailure`. Empty for the message of the Case itself. */
	checks: Grades,
	triggers: z.array(Trigger).readonly(),
	/** This Invocation did not run the Session. */
	reused: z.boolean(),
	session: SessionDescription,
	/** The Votes on this reply. */
	judgeSessions: z
		.array(
			z.strictObject({
				judge: z.string(),
				vote: Count,
				session: SessionDescription,
			}),
		)
		.readonly(),
	pessimized: z.array(Pessimization).readonly(),
	disclosed: z.array(Disclosure).readonly(),
	directory: z.string(),
});

const Finished = {
	...Run,
	/** From the root Case on. A Run that ended early has no message of its own Case. */
	messages: z.tuple([AnsweredMessage], AnsweredMessage).readonly(),
	graders: Grades,
	versions: RunVersions,
	stale: z.boolean(),
	/** Absent when another machine ran the last Session and shared only its results. */
	changes: z
		.array(
			z.strictObject({
				path: z.string(),
				status: z.enum(['created', 'modified', 'deleted']),
			}),
		)
		.readonly()
		.exactOptional(),
	/** Covers every Session of the Run. */
	observed: ObservedDigests,
};

export type FinishedRun = Readonly<z.infer<typeof FinishedRun>>;
const FinishedRun = z.discriminatedUnion('status', [
	z
		.strictObject({
			...Finished,
			status: z.literal('completed'),
			score: Probability,
			scoreUpper: Probability.exactOptional(),
		})
		.transform((run, { issues }) => {
			if (typeof run.scoreUpper === 'undefined' || run.scoreUpper > run.score) return run;
			issues.push({
				code: 'custom',
				path: ['scoreUpper'],
				message: 'An upper score must exceed the lower score of a Completed Run.',
				input: run.scoreUpper,
			});
			return z.NEVER;
		}),
	z.strictObject({
		...Finished,
		status: z.literal('blocked'),
		graders: z.array(BlockedGrade).readonly(),
		score: z.literal(0),
		scoreUpper: Absent,
	}),
	z.strictObject({
		...Finished,
		status: z.literal('errored'),
		score: Probability,
		scoreUpper: Absent,
	}),
]);

export type ScoredRun = SetFieldType<
	DistributedPick<
		FinishedRun,
		'case' | 'condition' | 'status' | 'score' | 'scoreUpper' | 'graders' | 'messages'
	>,
	'messages',
	NonEmptyTuple<ScoredMessage>
>;

type ScoredMessage = Pick<AnsweredMessage, 'triggers'>;

const RunRecord = z.discriminatedUnion('status', [FinishedRun, InterruptedRun]);
export type RunRecord = InterruptedRun | FinishedRun;

export type Reuse = Readonly<z.infer<typeof Reuse>>;
const Reuse = z.discriminatedUnion('type', [
	/**
	 * `unscored` sessions lack the evidence that a new grader needs on this machine. A `stranded`
	 * Attempt did not finish the current messages. Only the machine of its Sessions can continue it.
	 */
	z.strictObject({
		type: z.enum(['reused', 'new', 'forced', 'errored', 'unreadable', 'unscored', 'stranded']),
	}),
	z.strictObject({
		type: z.literal('changed'),
		dependencies: z.tuple([z.string()], z.string()).readonly(),
	}),
]);

export type Decision = (typeof DECISIONS)[number];
export const DECISIONS = ['passed', 'failed', 'unresolved'] as const;

export function absoluteLabel(policy: AbsolutePolicy) {
	switch (policy) {
		case 'minPassRate':
			return 'Minimum Plugin Pass Rate';
		case 'maxFailureRate':
			return 'Maximum Plugin Failure Rate';
		case 'minResolutionRate':
			return 'Minimum Plugin Resolution Rate';
	}
}
export type AbsolutePolicy = Declaration['policy'];

export type Declaration = Readonly<z.infer<typeof DECLARATION>>;
const DECLARATION = z.strictObject({
	grader: z.string(),
	source: z.string(),
	policy: z.enum(['minPassRate', 'maxFailureRate', 'minResolutionRate']),
});

const EVIDENCE = {
	...DECLARATION.shape,
	runs: Count,
	/** The Attempts that a stop or an Errored Run cut off. Any of them could have ended either way. */
	interrupted: Count,
	misses: z.array(Count).readonly(),
	incomplete: z.array(Count).readonly(),
	unavailable: z.array(Count).readonly(),
};
export type FailureRate = Readonly<z.infer<typeof FAILURE_RATE>>;
const FAILURE_RATE = z.strictObject({ failures: Count, per: z.int().positive() });

export type Finding = Readonly<z.infer<typeof FINDING>>;
const FINDING = z.discriminatedUnion('policy', [
	z.strictObject({
		...EVIDENCE,
		policy: z.literal('minPassRate'),
		limit: z.strictObject({ passes: Count, per: z.int().positive() }),
	}),
	z.strictObject({ ...EVIDENCE, policy: z.literal('maxFailureRate'), limit: FAILURE_RATE }),
	z.strictObject({
		...EVIDENCE,
		policy: z.literal('minResolutionRate'),
		limit: z.strictObject({ resolved: Count, per: z.int().positive() }),
	}),
]);

const FINDINGS = z.array(FINDING).readonly();
export type Enforcement = Readonly<z.infer<typeof Enforcement>>;
const Enforcement = z.strictObject({
	passed: FINDINGS,
	failed: FINDINGS,
	unresolved: FINDINGS,
	cleared: z.array(DECLARATION).readonly(),
	/** The Plugin Attempts that a Grader of an earlier message ended. */
	blocked: z.array(z.int()).readonly(),
	comparisons: z.array(ComparisonDecision).readonly(),
});

export type ReportedCase = Readonly<z.infer<typeof ReportedCase>>;
const ReportedCase = z.strictObject({
	...ComparedCaseSummary.shape,
	/** The Cases whose messages each Run sends first from the root Case on. */
	before: Strings,
	enforcement: Enforcement,
	/** Why each condition reused its stored sessions or ran them again. */
	reuse: z.strictObject({ baseline: Reuse.exactOptional(), plugin: Reuse.exactOptional() }),
});

export type PlannedInputs = z.infer<typeof PlannedInputs>;
/** The inputs of a Pin that are known before any Run. */
export const PlannedInputs = z.strictObject({
	plugins: z.record(
		z.string(),
		z.strictObject({
			full: z.string(),
			surface: z.string(),
			scope: z.string(),
			opaque: z.boolean(),
			/** The digest of each on-demand file and each skill or agent body by its ID. */
			dependencies: Digests,
		}),
	),
	run: HarnessSettings,
	definitions: z.record(
		z.string(),
		z.strictObject({
			digest: z.string(),
			plugins: Strings,
			shared: Strings,
		}),
	),
});

const PluginObservation = z.strictObject({
	surface: z.string(),
	scope: z.string(),
	dependencies: Digests,
});
export type CaseObservations = z.infer<typeof CaseObservations>;
export const CaseObservations = z.record(
	z.enum(CONDITIONS),
	z.record(z.string(), PluginObservation),
);

export type PinInputs = z.infer<typeof PinInputs>;
/** The inputs and Observations that a report compares against a Pin. */
export const PinInputs = z.strictObject({
	...PlannedInputs.shape,
	versions: z.strictObject({ baseline: RunVersions, plugin: RunVersions }),
	observed: z.record(z.string(), CaseObservations),
});

export type PinConflict = Readonly<z.infer<typeof PinConflict>>;
export const PinConflict = z.strictObject({
	harness: z.string(),
	report: z.string(),
	file: z.string(),
	cases: Strings,
	plugins: Strings,
	shared: Strings,
});

export type SettingChange = Readonly<z.infer<typeof SettingChange>>;
const SettingChange = z.strictObject({
	input: z.literal('setting'),
	key: z.string(),
	from: Value.exactOptional(),
	to: Value.exactOptional(),
});

export type Part = (typeof PARTS)[number];
/** The two uses of a Harness in one Invocation. */
export const PARTS = ['run', 'judge'] as const;

export type PinChange = Readonly<z.infer<typeof PinChange>>;
const PinChange = z.discriminatedUnion('input', [
	z.strictObject({
		input: z.literal('versions'),
		condition: z.enum(CONDITIONS),
		part: z.enum(PARTS),
		from: Strings,
		to: Strings,
	}),
	z.strictObject({ input: z.literal('plugin'), name: z.string() }),
	SettingChange,
]);

export const PluginDetails = z.strictObject({
	passes: Count,
	triggers: TriggerReading,
});

export const PinTally = Totals.transform(parseTotals);
const PluginTotals = { ...Totals.shape, details: PluginDetails.exactOptional() };
export const PluginTally = z.strictObject(PluginTotals).transform(parseTotals);

export const ConditionGraders = z
	.array(
		z
			.strictObject({
				id: z.string(),
				runs: z.int().positive(),
				total: z.number().nonnegative(),
				passes: Count,
				unavailable: Count.exactOptional(),
			})
			.transform((tally, { issues }) => {
				const { passes, total, runs, unavailable = 0 } = tally;
				if (passes <= total && total <= runs - unavailable) return tally;
				issues.push({ code: 'custom', message: 'Invalid Grader tally.', input: tally });
				return z.NEVER;
			}),
	)
	.transform(uniqueIds('Grader'));

export const GraderTallies = z.strictObject({
	baseline: ConditionGraders,
	plugin: ConditionGraders,
});
export type PinComparison = Readonly<z.infer<typeof PinComparison>>;
const PinComparison = z.strictObject({
	report: z.string(),
	startedAt: z.iso.datetime(),
	changes: z.array(PinChange).readonly(),
	changed: Strings,
	graders: z.record(z.string(), GraderTallies).exactOptional(),
	cases: z.record(
		z.string(),
		z
			.strictObject({
				...PluginTotals,
				/** The finished Runs of each Condition that did not end with a pinned Session. */
				fresh: z.record(z.enum(CONDITIONS), Count),
			})
			.transform(parseTotals),
	),
	/** A Role is absent when the Pin has no Run of its Cases in the Condition. */
	baseline: z.array(PinVerdict).readonly(),
	plugin: z.array(PinVerdict).readonly(),
});
/** The current saved report format. */
export const REPORT_VERSION = 13;

export type Mode = z.infer<typeof Mode>;
const Mode = z.enum(['lite', 'full']);

export type Report = z.infer<typeof ReportSchema>;
export const ReportSchema = z
	.strictObject({
		version: z.literal(REPORT_VERSION),
		mode: Mode,
		id: z.string(),
		suite: z.string(),
		globs: Strings,
		startedAt: z.iso.datetime(),
		settings: Settings,
		versions: HarnessVersions,
		stale: z.array(StaleRuns).readonly(),
		confidence: Probability,
		stopped: Stop.exactOptional(),
		runs: z.array(RunRecord).readonly(),
		cost: CostTotals,
		cases: z.array(ReportedCase).transform(uniqueIds('Case')).readonly(),
		roles: z.array(ComparedRoleSummary).readonly(),
		/** Empty when an agent Session errored or a Vote reached its retry limit. */
		verdicts: z.array(RoleVerdict).readonly(),
		/** The most Attempts of each Case in each Condition that the Mode allows. */
		attemptLimit: z.int().positive(),
		inputs: PinInputs,
		pin: PinComparison.exactOptional(),
		pinConflict: PinConflict.exactOptional(),
	})
	.readonly();

/** A lookup by ID must select the same entry regardless of file order. */
export function uniqueIds(kind: 'Case' | 'Grader') {
	return <T extends { id: string }>(value: T[], { issues }: z.RefinementCtx) => {
		const seen = new Set<string>();
		for (const [index, { id }] of value.entries()) {
			if (seen.has(id)) {
				issues.push({
					code: 'custom',
					path: [index, 'id'],
					message: `Duplicate ${kind} ID: \`${id}\`.`,
					input: id,
				});
				return z.NEVER;
			}
			seen.add(id);
		}
		return value;
	};
}

/** The current Invocation's finished and planned Runs as of one finished Run. */
export interface Progress {
	readonly finished: number;
	readonly total: number;
	readonly harness: string;
}
