import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import { ComparisonDecision } from './comparisons.ts';
import { CONDITIONS } from './condition.ts';
import { PARTS } from './labels.ts';
import { ROLES } from './role.ts';
import {
	ComparedCaseSummary,
	ComparedRoleSummary,
	Count,
	Probability,
	RoleVerdict,
	SizedVerdict,
	Sizing,
	Trigger,
	TriggerReading,
	TurnSummary,
} from './summaries.ts';

export type { Trigger } from './summaries.ts';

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

export type Stop = Readonly<z.infer<typeof Stop>>;
const Stop = z.discriminatedUnion('reason', [
	z.strictObject({ reason: z.literal('interrupt') }),
	z.strictObject({
		reason: z.literal('rate_limit'),
		limit: z.string().exactOptional(),
		resetsAt: z.iso.datetime({ offset: true }).exactOptional(),
	}),
	z.strictObject({ reason: z.literal('error'), message: z.string() }),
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
const CostTotals = z.strictObject({ agent: KindTotals, judge: KindTotals, recording: KindTotals });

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
export const ObservedDigests = z.strictObject({ whole: Strings, excerpts: Digests.readonly() });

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

export type VoteVerdict = z.infer<typeof VoteVerdict>;
export const VoteVerdict = z.strictObject({
	verdict: z.enum(['PASS', 'FAIL']),
	rationale: z.string(),
});

const Grade = {
	zeroOnFailure: z.boolean(),
	id: z.string(),
	weight: z.number().nonnegative(),
	score: Probability,
	reused: z.boolean(),
};
export type CheckGrade = Readonly<z.infer<typeof CHECK_GRADE>>;
const CHECK_GRADE = z
	.strictObject({
		...Grade,
		kind: z.literal('check'),
		value: z.union([z.boolean(), Probability, z.null()]),
		rationale: z.string().exactOptional(),
	})
	.check(({ value: grade, issues }) => {
		const score = typeof grade.value === 'number' ? grade.value : Number(grade.value === true);
		if (grade.score !== score) {
			issues.push({
				code: 'custom',
				path: ['score'],
				message: 'Check score does not match its value.',
				input: grade.score,
			});
		}
	});

export type JudgeGrade = Readonly<z.infer<typeof JudgeGrade>>;
const JudgeGrade = z.strictObject({
	...Grade,
	kind: z.literal('judge'),
	votes: z.array(VoteVerdict).readonly(),
});

export type GraderOutcome = CheckGrade | JudgeGrade;

const Run = { case: z.string(), condition: z.enum(CONDITIONS), attempt: z.int().positive() };
export type InterruptedRun = Readonly<z.infer<typeof InterruptedRun>>;
const InterruptedRun = z.strictObject({ ...Run, status: z.literal('interrupted') });

export type FinishedRun = Readonly<z.infer<typeof FinishedRun>>;
const FinishedRun = z.strictObject({
	...Run,
	/** The ID of the Recording that the Session continues. */
	continues: z.string().exactOptional(),
	status: z.enum(['completed', 'errored']),
	score: z.number(),
	graders: z.array(z.discriminatedUnion('kind', [CHECK_GRADE, JudgeGrade])).readonly(),
	triggers: z.array(Trigger).readonly(),
	reused: z.boolean(),
	versions: RunVersions,
	stale: z.boolean(),
	passed: z.boolean(),
	/** Absent when another machine ran the session and shared only its results. */
	changes: z
		.array(
			z.strictObject({
				path: z.string(),
				status: z.enum(['created', 'modified', 'deleted']),
			}),
		)
		.readonly()
		.exactOptional(),
	session: SessionDescription,
	/** Covers the Session and every Recording before it. */
	observed: ObservedDigests,
	pessimized: z.array(Pessimization).readonly(),
	disclosed: z.array(Disclosure).readonly(),
	judgeSessions: z
		.array(
			z.strictObject({
				judge: z.string(),
				vote: Count,
				session: SessionDescription,
			}),
		)
		.readonly(),
	directory: z.string(),
});

export type ScoredRun = Pick<
	FinishedRun,
	'case' | 'condition' | 'status' | 'score' | 'graders' | 'triggers'
>;

const RunRecord = z.discriminatedUnion('status', [InterruptedRun, FinishedRun]);
export type RunRecord = InterruptedRun | FinishedRun;

export type TurnCheck = Readonly<z.infer<typeof TurnCheck>>;
const TurnCheck = z.strictObject({
	id: z.string(),
	result: z.enum(['PASS', 'FAIL', 'ERROR', 'UNAVAILABLE']),
	rationale: z.string().exactOptional(),
	votes: z.array(VoteVerdict).readonly().exactOptional(),
});

export type ReportedRecording = Readonly<z.infer<typeof ReportedRecording>>;
/** The recorded Session of a Turn that a selected Case reached. */
const ReportedRecording = z.strictObject({
	/** The ID of the recorded Session. */
	id: z.string(),
	turn: z.string(),
	condition: z.enum(CONDITIONS),
	/** The Recording of the Turn before it. */
	continues: z.string().exactOptional(),
	triggers: z.array(Trigger).readonly(),
	/** Empty without Turn Assertions or when a stop ended their check. */
	checks: z.array(TurnCheck).readonly(),
	/** The Cases that a failed check keeps from continuing. */
	blocked: Strings,
	session: SessionDescription,
	pessimized: z.array(Pessimization).readonly(),
	disclosed: z.array(Disclosure).readonly(),
	directory: z.string(),
});

export type Reuse = Readonly<z.infer<typeof Reuse>>;
const Reuse = z.discriminatedUnion('type', [
	/** `unscored` sessions lack the evidence that a new grader needs on this machine. */
	z.strictObject({
		type: z.enum(['reused', 'new', 'forced', 'errored', 'unreadable', 'unscored']),
	}),
	z.strictObject({
		type: z.literal('changed'),
		excerpts: z.tuple([z.string()], z.string()).readonly(),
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
	comparisons: z.array(ComparisonDecision).readonly().exactOptional(),
});

export type ReportedCase = Readonly<z.infer<typeof ReportedCase>>;
const ReportedCase = z.strictObject({
	...ComparedCaseSummary.shape,
	/** The Turn that the Case continues. */
	after: z.string().exactOptional(),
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
			excerpts: Digests,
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
	/** The definition of each Turn that a selected Case continues at any depth. */
	turns: Digests,
});

const PluginObservation = z.strictObject({
	surface: z.string(),
	scope: z.string(),
	excerpts: Digests,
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

export const PinTally = z
	.strictObject({ runs: Count, total: z.number().nonnegative() })
	.check(checkTally);

export const PluginDetails = z.strictObject({
	passes: Count,
	finished: Count,
	triggers: TriggerReading,
});

/** What a Pin and its comparison hold of a Turn. */
export const TurnDetails = TurnSummary.pick({ recordings: true, triggers: true });

export const ConditionGraders = z
	.array(
		z
			.strictObject({
				id: z.string(),
				runs: Count,
				total: z.number().nonnegative(),
				passes: Count,
				unavailable: Count.exactOptional(),
				errored: z
					.strictObject({ runs: z.int().positive(), failures: Count })
					.exactOptional(),
			})
			.transform((tally, { issues }) => {
				const { passes, total, runs, unavailable = 0, errored } = tally;
				const validRuns =
					typeof errored === 'undefined' ? runs > 0 : errored.failures <= errored.runs;
				if (passes <= total && total <= runs - unavailable && validRuns) {
					return tally;
				}
				issues.push({ code: 'custom', message: 'Invalid Grader tally.', input: tally });
				return z.NEVER;
			}),
	)
	.check(uniqueIds('Grader'));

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
				...PinTally.shape,
				details: PluginDetails.exactOptional(),
			})
			.check(checkTally),
	),
	/** Each Turn whose definition matches the Pin. */
	turns: z.record(z.string(), TurnDetails),
	baseline: z.array(RoleVerdict).readonly(),
	plugin: z.array(RoleVerdict).readonly(),
});
export function checkTally({
	value,
	issues,
}: z.core.ParsePayload<{ runs: number; total: number }>) {
	if (value.total > value.runs) {
		issues.push({
			code: 'custom',
			path: ['total'],
			message: 'Total score exceeds completed Runs.',
			input: value.total,
		});
	}
}

/** The current saved report format. */
export const REPORT_VERSION = 9;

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
		power: Probability,
		stopped: Stop.exactOptional(),
		incompleteRoles: z.array(z.enum(ROLES)).readonly().exactOptional(),
		recordings: z.array(ReportedRecording).check(uniqueIds('Recording')).readonly(),
		runs: z.array(RunRecord).readonly(),
		cost: CostTotals,
		turns: z.array(TurnSummary).check(uniqueIds('Turn')).readonly(),
		cases: z.array(ReportedCase).check(uniqueIds('Case')).readonly(),
		roles: z.array(ComparedRoleSummary).readonly(),
		verdicts: z.array(SizedVerdict).readonly(),
		sizing: Sizing,
		inputs: PinInputs,
		pin: PinComparison.exactOptional(),
		pinConflict: PinConflict.exactOptional(),
	})
	.readonly();

/** A lookup by ID must select the same entry regardless of file order. */
export function uniqueIds(kind: 'Case' | 'Grader' | 'Recording' | 'Turn') {
	return ({ value, issues }: z.core.ParsePayload<readonly { id: string }[]>) => {
		const seen = new Set<string>();
		for (const [index, { id }] of value.entries()) {
			if (seen.has(id)) {
				issues.push({
					code: 'custom',
					path: [index, 'id'],
					message: `Duplicate ${kind} ID: \`${id}\`.`,
					input: id,
				});
				return;
			}
			seen.add(id);
		}
	};
}

/** The current Invocation's finished and planned Runs as of one finished Run. */
export interface Progress {
	readonly finished: number;
	readonly total: number;
	readonly harness: string;
}
