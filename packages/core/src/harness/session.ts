import type { Except } from 'type-fest';
import { z } from 'zod';

import type { SessionInfo, TokenUsage as Usage } from '#contract/trace.ts';

/** The tokens of one model, so that the cache reads and writes of a session can be measured. */
const TokenUsage = z.strictObject({
	inputTokens: z.number(),
	outputTokens: z.number(),
	cacheReadInputTokens: z.number(),
	cacheCreationInputTokens: z.number(),
}) satisfies z.ZodType<Usage>;

// Plain strings because a cached session outlives the harness version whose unions narrow them.
export type SessionDescription = z.infer<typeof SessionDescription>;
export const SessionDescription = z.strictObject({
	model: z.string().exactOptional(),
	outcome: z.string().exactOptional(),
	turns: z.number().exactOptional(),
	durationMs: z.number().exactOptional(),
	/** The wait for the first token of the first reply. */
	firstTokenMs: z.number().exactOptional(),
	/** The tokens that the context of the model holds. */
	contextWindow: z.number().exactOptional(),
	costUsd: z.number().exactOptional(),
	/** The tokens of every model call of the session itself by model. `costUsd` counts them the same way. */
	usage: z.record(z.string(), TokenUsage).exactOptional(),
	errors: z.array(z.string()),
}) satisfies z.ZodType<SessionInfo>;

/** What a harness describes; the cost and the tokens follow from the totals that it reports. */
export type HarnessDescription = Except<SessionDescription, 'costUsd' | 'usage'>;

export type Totals = z.infer<typeof Totals>;
/** What a session reports in total: the tokens of each model and its cost when the harness prices it. */
export const Totals = z.strictObject({
	costUsd: z.number().exactOptional(),
	usage: z.record(z.string(), TokenUsage),
});
