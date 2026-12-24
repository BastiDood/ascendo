import { AscendoError } from '@ascendo/core';

import type { Condition } from '#run/condition.ts';
import type { CodeCheck } from '#run/discover/index.ts';
import type { CheckGrade, JudgeGrade, GraderOutcome } from '#run/score/index.ts';

import type { CheckEvidence } from './checks.ts';
import { judge, type Ballot, type JudgeContext } from './judge.ts';
import { EvidenceError } from './session.ts';

export { CheckEvidence } from './checks.ts';
export { SessionEvidence } from './session.ts';
export { tally } from './judge.ts';

export { codeDigests, graderSources, type CodeDigests } from './digest.ts';
export { judgeDigests, prepareJudge, StoredJudgement, scrubJudgement } from './judge.ts';
export { SCORE, scrubScore, type Score } from './score.ts';
export type { Ballot, JudgeContext, Judged, JudgeDigests, JudgeSession } from './judge.ts';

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
		super(
			`Grader \`${grader}\` failed in case \`${evalCase}\` for the \`${condition}\` run \`${attempt}\`.`,
			options,
		);
		this.case = evalCase;
		this.condition = condition;
		this.attempt = attempt;
		this.grader = grader;
	}
}

export async function checkGrader(
	run: GradedRun,
	ctx: CheckEvidence,
	{ id, grader: { check } }: CodeCheck,
) {
	return await withFailure({ ...run, grader: id }, async () => {
		const { value, rationale } = await check.evaluate(ctx);
		return { value, score: Number(value), rationale };
	});
}

export async function castJudge(run: GradedRun, judging: JudgeContext, id: string, ballot: Ballot) {
	return await withFailure(
		{ ...run, grader: id },
		judge.bind(null, judging, id, ballot),
		judging.signal,
	);
}

type Settings = Pick<GraderOutcome, 'weight' | 'zeroOnFailure'>;
type CheckResult = Omit<CheckGrade, keyof Settings>;
type JudgeResult = Omit<JudgeGrade, keyof Settings>;
export type GradeResult = CheckResult | JudgeResult;

interface CaseCheck extends CheckResult {
	readonly settings: Settings;
}

interface CaseJudge extends JudgeResult {
	readonly settings: Settings;
}

/** Apply the current Case settings even when the Store supplied the result. */
export function caseGrades(results: readonly (CaseCheck | CaseJudge)[]) {
	const grades: GraderOutcome[] = [];
	for (const {
		settings: { weight, zeroOnFailure },
		...result
	} of results) {
		grades.push({ ...result, weight, zeroOnFailure });
	}
	return grades;
}

/** A stop rejects `task` with the reason of `signal`. The Grader did not fail then. */
export async function withFailure<T>(
	failure: GraderFailure,
	task: () => Promise<T>,
	signal?: AbortSignal,
) {
	try {
		return await task();
	} catch (error) {
		if (error instanceof EvidenceError) throw error;
		throw signal?.aborted === true && error === signal.reason
			? error
			: new GraderError(failure, { cause: error });
	}
}
