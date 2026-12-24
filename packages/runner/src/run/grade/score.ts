import type { Score as ScoreContract } from '@ascendo/core';
import { z } from 'zod';

const UNIT = z.number().min(0).max(1);

export type Score = z.infer<typeof SCORE>;
export const SCORE = z
	.strictObject({
		value: z.union([z.boolean(), UNIT]).nullable(),
		score: UNIT,
		rationale: z.string().exactOptional(),
	})
	.transform((result, { issues }) => {
		if (result.score === Number(result.value)) return result;
		issues.push({
			code: 'custom',
			input: result,
			message: 'The score does not agree with the evaluation.',
		});
		return z.NEVER;
	}) satisfies z.ZodType<ScoreContract>;

export function scrubScore(score: Score, scrub: (text: string) => string) {
	const { rationale } = score;
	return typeof rationale === 'undefined' ? score : { ...score, rationale: scrub(rationale) };
}
