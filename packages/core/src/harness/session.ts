import type { Except } from 'type-fest';
import { z } from 'zod';

/** The tokens of one model, so that the cache reads and writes of a session can be measured. */
const TokenUsage = z.strictObject({
	inputTokens: z.number(),
	outputTokens: z.number(),
	cacheReadInputTokens: z.number(),
	cacheCreationInputTokens: z.number(),
});
export type TokenUsage = z.infer<typeof TokenUsage>;

// Plain strings because a cached session outlives the harness version whose unions narrow them.
export const SessionDescription = z.strictObject({
	model: z.string().exactOptional(),
	outcome: z.string().exactOptional(),
	turns: z.number().exactOptional(),
	durationMs: z.number().exactOptional(),
	costUsd: z.number().exactOptional(),
	/** The tokens of every model call of the session itself by model. `costUsd` counts them the same way. */
	usage: z.record(z.string(), TokenUsage).exactOptional(),
	errors: z.array(z.string()),
});
export type SessionDescription = z.infer<typeof SessionDescription>;

/** What a harness describes; the cost and the tokens follow from the totals that it reports. */
export type HarnessDescription = Except<SessionDescription, 'costUsd' | 'usage'>;

/** What a session reports in total: the tokens of each model and its cost when the harness prices it. */
export const Totals = z.strictObject({
	costUsd: z.number().exactOptional(),
	usage: z.record(z.string(), TokenUsage),
});
export type Totals = z.infer<typeof Totals>;
