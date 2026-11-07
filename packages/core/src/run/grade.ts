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
	readonly grader: string;

	constructor(grader: string, cause: z.ZodError) {
		super(`Grader ${grader} returned an invalid score.`, { cause });
		this.grader = grader;
	}
}

export interface NamedGrader {
	readonly id: string;
	readonly grader: GraderExport;
}

export async function grade(graders: readonly NamedGrader[], ctx: GradeContext) {
	// One grader after another, so that judge sessions do not run at the same time.
	return await Array.fromAsync(
		graders,
		async ({ id, grader }) => await gradeOne(id, grader, ctx),
	);
}

async function gradeOne(id: string, { weight, required, check }: GraderExport, ctx: GradeContext) {
	const metadata = { id, weight: weight ?? DEFAULT_WEIGHT, required: required ?? false };
	const value = await check(ctx);
	try {
		return { ...metadata, ...Score.parse(value) };
	} catch (error) {
		if (error instanceof z.ZodError) throw new InvalidScoreError(id, error);
		throw error;
	}
}
