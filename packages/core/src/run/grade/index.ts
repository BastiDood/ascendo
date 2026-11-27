import { z } from 'zod';

import type { GradeContext, Score as ScoreContract } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';
import type { Arm } from '#run/arm.ts';
import type { GraderExport, Judge, Case } from '#run/discover/index.ts';

import { judge, type Ballot, type JudgeContext, type Judgement } from './judge.ts';

export { resolveJudge, SharedEvidence } from './judge.ts';
export type { Ballot, JudgeContext, Judged, Judgement, JudgeSession } from './judge.ts';

const Score = z.strictObject({
	score: z.number().min(0).max(1),
	rationale: z.string().exactOptional(),
}) satisfies z.ZodType<ScoreContract>;

export class InvalidScoreError extends AscendoError {
	override readonly name = 'InvalidScoreError';

	constructor(cause: z.ZodError) {
		super('The grader returned an invalid score.', { cause });
	}
}

/** The run that a grader grades, so that a failure names it. */
export interface GradedRun {
	readonly case: string;
	readonly arm: Arm;
	readonly attempt: number;
}

interface GraderFailure extends GradedRun {
	readonly grader: string;
}

export class GraderError extends AscendoError implements GraderFailure {
	override readonly name = 'GraderError';
	readonly case: string;
	readonly arm: Arm;
	readonly attempt: number;
	readonly grader: string;

	constructor({ case: evalCase, arm, attempt, grader }: GraderFailure, options: ErrorOptions) {
		super(`Grader ${grader} failed in case ${evalCase}, ${arm} run ${attempt}.`, options);
		this.case = evalCase;
		this.arm = arm;
		this.attempt = attempt;
		this.grader = grader;
	}
}

export async function checkGraders(graders: Case['graders'], ctx: GradeContext, run: GradedRun) {
	return await Promise.all(
		graders.map(async ({ id, grader }) => {
			const failure = { ...run, grader: id };
			const score = await withFailure(failure, async () =>
				parseScore(await grader.check(ctx)),
			);
			return outcomeOf(id, grader, score);
		}),
	);
}

/** The votes of one judge run as soon as a slot is free. */
export async function castJudge(
	{ id }: Judge,
	ballot: Ballot,
	run: GradedRun,
	judging: JudgeContext,
) {
	return await withFailure({ ...run, grader: id }, async () => await judge(id, ballot, judging));
}

/** The weight and `required` of a judge apply to its stored votes, so that changing them votes no more. */
export function judgeOutcome({ id, frontMatter }: Judge, { score, rationale }: Judgement) {
	return outcomeOf(id, frontMatter, { score, rationale });
}

function outcomeOf(
	id: string,
	{ weight, required }: Pick<GraderExport, 'weight' | 'required'>,
	score: z.infer<typeof Score>,
) {
	return { id, weight, required, ...score };
}

async function withFailure<T>(failure: GraderFailure, task: () => Promise<T>) {
	try {
		return await task();
	} catch (error) {
		throw new GraderError(failure, { cause: error });
	}
}

function parseScore(value: unknown) {
	const { success, data, error } = Score.safeParse(value);
	if (success) return data;
	throw new InvalidScoreError(error);
}
