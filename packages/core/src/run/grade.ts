import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import type { GradeContext } from '#index.ts';

import type { GraderExport } from './parse.ts';

const DEFAULT_WEIGHT = 1;

const Score = z.strictObject({
	score: z.number().min(0).max(1),
	rationale: z.string().exactOptional(),
});

export class InvalidScoreError extends AscendoError {
	override readonly name = 'InvalidScoreError';

	constructor(cause: z.ZodError) {
		super('The grader returned an invalid score.', { cause });
	}
}

/** The run that a grader grades, so that a failure names it. */
interface GradedRun {
	readonly task: string;
	readonly attempt: number;
}

interface GraderFailure extends GradedRun {
	readonly grader: string;
}

export class GraderError extends AscendoError implements GraderFailure {
	override readonly name = 'GraderError';
	readonly task: string;
	readonly attempt: number;
	readonly grader: string;

	constructor({ task, attempt, grader }: GraderFailure, options: ErrorOptions) {
		super(`Grader ${grader} failed in task ${task}, run ${attempt}.`, options);
		this.task = task;
		this.attempt = attempt;
		this.grader = grader;
	}
}

export interface NamedGrader {
	readonly id: string;
	readonly grader: GraderExport;
}

export async function grade(graders: readonly NamedGrader[], ctx: GradeContext, run: GradedRun) {
	// One grader after another, so that judge sessions do not run at the same time.
	return await Array.fromAsync(
		graders,
		async ({ id, grader }) => await gradeOne(id, grader, ctx, run),
	);
}

async function gradeOne(
	id: string,
	{ weight, required, check }: GraderExport,
	ctx: GradeContext,
	run: GradedRun,
) {
	const score = await runCheck(check, ctx, { ...run, grader: id });
	return { id, weight: weight ?? DEFAULT_WEIGHT, required: required ?? false, ...score };
}

async function runCheck(check: GraderExport['check'], ctx: GradeContext, failure: GraderFailure) {
	try {
		return parseScore(await check(ctx));
	} catch (error) {
		throw new GraderError(failure, { cause: error });
	}
}

function parseScore(value: unknown) {
	try {
		return Score.parse(value);
	} catch (error) {
		if (error instanceof z.ZodError) throw new InvalidScoreError(error);
		throw error;
	}
}
