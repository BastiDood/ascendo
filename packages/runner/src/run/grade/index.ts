import { type GradeContext, AscendoError } from '@ascendo/core';

import type { Condition } from '#run/condition.ts';
import type { Case, CodeCheck } from '#run/discover/index.ts';
import type { CheckGrade, JudgeGrade, GraderOutcome } from '#run/score/index.ts';

import { judge, type Ballot, type JudgeContext } from './judge.ts';

export { tally } from './judge.ts';

export { databaseEvidence } from './databases.ts';
export { codeDigests, graderSources, type CodeDigests } from './digest.ts';
export {
	judgeDigests,
	prepareEvidence,
	StoredJudgement,
	scrubJudgement,
	type PreparedEvidence,
} from './judge.ts';
export { SCORE, scrubScore } from './score.ts';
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
	ctx: GradeContext,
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

export type GradeResult =
	| Omit<CheckGrade, 'weight' | 'zeroOnFailure'>
	| Omit<JudgeGrade, 'weight' | 'zeroOnFailure'>;

/** Apply the current Case settings even when the Store supplied the results. */
export function caseGrades(
	{ graders, judges }: Pick<Case, 'graders' | 'judges'>,
	results: readonly GradeResult[],
) {
	const settings = new Map<string, Pick<GraderOutcome, 'weight' | 'zeroOnFailure'>>();
	for (const { id, grader } of graders) settings.set(id, grader);

	for (const { id, frontMatter } of judges) settings.set(id, frontMatter);

	const outcomes: GraderOutcome[] = [];
	for (const result of results) {
		const scoring = settings.get(result.id);
		if (typeof scoring === 'undefined') {
			throw new AscendoError(`No Case settings for Grader \`${result.id}\`.`);
		}

		const { weight, zeroOnFailure } = scoring;
		outcomes.push({ ...result, weight, zeroOnFailure });
	}
	return outcomes;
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
		throw signal?.aborted === true && error === signal.reason
			? error
			: new GraderError(failure, { cause: error });
	}
}
