import type { GradeContext } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';
import type { Condition } from '#run/condition.ts';
import type { Judge, NamedGrader } from '#run/discover/index.ts';
import type { CheckGrade, JudgeGrade } from '#run/score/index.ts';

import { judge, tally, type Ballot, type Judged, type JudgeContext } from './judge.ts';
import type { Score } from './score.ts';

export { codeDigests, graderSources, type CodeDigests } from './digest.ts';
export { judgeDigests, SharedEvidence, Verdict } from './judge.ts';
export type { Ballot, JudgeContext, Judged, JudgeDigests, JudgeSession } from './judge.ts';
export { Score } from './score.ts';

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
	return await withFailure({ ...run, grader: id }, async () => await grader.check(ctx));
}

/** What a step returned, now or in an earlier invocation. */
interface Filled<Value> {
	readonly value: Value;
	readonly cached: boolean;
}

/** The weight and failure settings apply to the stored score, so that changing them runs no grader. */
export function checkOutcome(
	{ id, grader: { weight, zeroOnFailure, propagateOnFailure } }: NamedGrader,
	{ value, cached }: Filled<Score>,
) {
	return {
		id,
		weight,
		zeroOnFailure,
		propagateOnFailure,
		...value,
		reused: cached,
	} satisfies CheckGrade;
}

/** The first vote of a judge runs alone. The others follow it, each as soon as a slot is free. */
export async function castJudge(id: string, ballot: Ballot, run: GradedRun, judging: JudgeContext) {
	return await withFailure({ ...run, grader: id }, async () => await judge(id, ballot, judging));
}

/**
 * The vote rule, the weight, and failure settings apply to the stored verdicts, so that changing them
 * votes no more. The outcome keeps each vote with its reason in place of a rationale.
 */
export function judgeOutcome(
	{ id, frontMatter: { weight, zeroOnFailure, propagateOnFailure } }: Judge,
	{ value: { verdicts }, cached }: Filled<Pick<Judged, 'verdicts'>>,
) {
	return {
		zeroOnFailure,
		propagateOnFailure,
		id,
		weight,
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
