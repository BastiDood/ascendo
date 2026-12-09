import type { Except } from 'type-fest';
import { z } from 'zod';

export type SessionKind = 'agent' | 'judge' | 'recording';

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

/** An errored session is graded like a completed one. No summary counts it. No later run reuses it. */
export function statusOf(errors: SessionDescription['errors']) {
	return errors.length === 0 ? 'completed' : 'errored';
}

/** What a session reports in total: the tokens of each model and its cost when the harness prices it. */
export const Totals = z.strictObject({
	costUsd: z.number().exactOptional(),
	usage: z.record(z.string(), TokenUsage),
});
export type Totals = z.infer<typeof Totals>;

/** The description with the cost and the tokens of the session itself. */
export function describeSession(
	description: HarnessDescription,
	reported: Totals | undefined,
	carried: Totals | undefined,
) {
	return typeof reported === 'undefined'
		? description
		: ({ ...description, ...ownTotals(reported, carried) } satisfies SessionDescription);
}

/** The tokens that one model spent in a session. */
type ModelUsage = readonly [model: string, tokens: TokenUsage];

/**
 * A resumed or forked session continues from the totals that its transcript saved, so that its own
 * spend is the difference. A model that only the transcript used drops out. The own cost is known
 * only when both totals give one.
 */
export function ownTotals(reported: Totals, carried: Totals | undefined) {
	if (typeof carried === 'undefined') return reported;

	const usage = Object.entries(reported.usage).reduce<ModelUsage[]>((spends, [model, tokens]) => {
		const before = carried.usage[model];
		if (typeof before === 'undefined') {
			spends.push([model, tokens]);
			return spends;
		}

		const spent = {
			inputTokens: tokens.inputTokens - before.inputTokens,
			outputTokens: tokens.outputTokens - before.outputTokens,
			cacheReadInputTokens: tokens.cacheReadInputTokens - before.cacheReadInputTokens,
			cacheCreationInputTokens:
				tokens.cacheCreationInputTokens - before.cacheCreationInputTokens,
		};
		if (Object.values(spent).some(count => count !== 0)) spends.push([model, spent]);
		return spends;
	}, []);
	const own = Object.fromEntries(usage);
	return typeof reported.costUsd === 'undefined' || typeof carried.costUsd === 'undefined'
		? ({ usage: own } satisfies Totals)
		: ({ costUsd: reported.costUsd - carried.costUsd, usage: own } satisfies Totals);
}
