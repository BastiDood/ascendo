import { z } from 'zod';

import type { Score as ScoreContract } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';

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

/** What a grader returned. The grader is user code. Its type thus guarantees nothing. */
export function parseScore(value: unknown) {
	try {
		return Score.parse(value);
	} catch (error) {
		throw error instanceof z.ZodError ? new InvalidScoreError(error) : error;
	}
}
