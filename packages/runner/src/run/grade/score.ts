import { type Score as ScoreContract, AscendoError } from '@ascendo/core';
import { z } from 'zod';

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

export function scrubScore(score: Score, scrub: (text: string) => string) {
	const { rationale } = score;
	return typeof rationale === 'undefined' ? score : { ...score, rationale: scrub(rationale) };
}

/** What a grader returned. The grader is user code. Its type thus guarantees nothing. */
export function parseScore(value: unknown) {
	try {
		return Score.parse(value);
	} catch (error) {
		throw error instanceof z.ZodError ? new InvalidScoreError(error) : error;
	}
}
