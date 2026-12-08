import { z } from 'zod';

import type { GradeContext, Score as ScoreContract } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';
import type { Condition } from '#run/condition.ts';
import type { Judge, NamedGrader } from '#run/discover/index.ts';
import type { CheckGrade, JudgeGrade } from '#run/score/index.ts';

import { judge, tally, type Ballot, type Judged, type JudgeContext } from './judge.ts';

export { digestGrader } from './digest.ts';
export { resolveJudge, SharedEvidence, SYSTEM_PROMPT, Verdict } from './judge.ts';
export type { Ballot, JudgeContext, Judged, JudgeSession } from './judge.ts';

export const Score = z.strictObject({
	score: z.number().min(0).max(1),
	rationale: z.string().exactOptional(),
}) satisfies z.ZodType<ScoreContract>;
export type Score = z.infer<typeof Score>;

export class InvalidScoreError extends AscendoError {
	override readonly name = 'InvalidScoreError';

	constructor(cause: z.ZodError) {
		super('The grader returned an invalid score.', { cause });
	}
}

/** The run that a grader grades, so that a failure names it. */
export interface GradedRun {
	readonly case: string;
	readonly condition: Condition;
	readonly attempt: number;
}

interface GraderFailure extends GradedRun {
	readonly grader: string;
}

/** Any failure of a Grader, an invalid score and a failed Judge included. Its `cause` is the failure. */
export class GraderError extends AscendoError implements GraderFailure {
	override readonly name = 'GraderError';
	readonly case: string;
	readonly condition: Condition;
	readonly attempt: number;
	readonly grader: string;

	constructor(
		{ case: evalCase, condition, attempt, grader }: GraderFailure,
		options: ErrorOptions,
	) {
		super(`Grader ${grader} failed in case ${evalCase}, ${condition} run ${attempt}.`, options);
		this.case = evalCase;
		this.condition = condition;
		this.attempt = attempt;
		this.grader = grader;
	}
}

export async function checkGrader({ id, grader }: NamedGrader, ctx: GradeContext, run: GradedRun) {
	return await withFailure({ ...run, grader: id }, async () =>
		parseScore(await grader.check(ctx)),
	);
}

/** What a step returned, now or in an earlier invocation. */
interface Filled<Value> {
	readonly value: Value;
	readonly cached: boolean;
}

/** The weight and `required` apply to the stored score, so that changing them runs no grader. */
export function checkOutcome(
	{ id, grader: { weight, required } }: NamedGrader,
	{ value, cached }: Filled<Score>,
) {
	return { id, weight, required, ...value, reused: cached } satisfies CheckGrade;
}

/** The first vote of a judge runs alone, and the others follow it, each as soon as a slot is free. */
export async function castJudge(id: string, ballot: Ballot, run: GradedRun, judging: JudgeContext) {
	return await withFailure({ ...run, grader: id }, async () => await judge(id, ballot, judging));
}

/**
 * The vote rule, the weight, and `required` apply to the stored verdicts, so that changing them votes
 * no more. The outcome keeps each vote with its reason, in place of a rationale.
 */
export function judgeOutcome(
	{ id, frontMatter: { weight, required } }: Judge,
	{ value: { verdicts }, cached }: Filled<Pick<Judged, 'verdicts'>>,
) {
	return {
		id,
		weight,
		required,
		score: tally(verdicts),
		votes: verdicts,
		reused: cached,
	} satisfies JudgeGrade;
}

async function withFailure<T>(failure: GraderFailure, task: () => Promise<T>) {
	try {
		return await task();
	} catch (error) {
		throw new GraderError(failure, { cause: error });
	}
}

function parseScore(value: unknown) {
	try {
		return Score.parse(value);
	} catch (error) {
		throw error instanceof z.ZodError ? new InvalidScoreError(error) : error;
	}
}
