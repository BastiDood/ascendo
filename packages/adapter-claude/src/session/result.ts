import type {
	SDKRateLimitInfo,
	SDKResultMessage,
	SDKSystemMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { HarnessDescription, RateLimit, Totals } from '@ascendo/core/adapter';
import type { Writable } from 'type-fest';

/** The cost and the tokens of the result, which also cover what a resumed transcript carried. */
export function reportedTotals({ total_cost_usd: costUsd, modelUsage }: SDKResultMessage) {
	return {
		costUsd,
		usage: Object.fromEntries(
			Object.entries(modelUsage).map(
				([
					model,
					{ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens },
				]) => [
					model,
					{ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens },
				],
			),
		),
	} satisfies Totals;
}

export function rateLimitOf({ rateLimitType, resetsAt }: SDKRateLimitInfo) {
	const limit: Writable<RateLimit> = {};
	if (typeof rateLimitType !== 'undefined') limit.limit = rateLimitType;
	// The SDK reports seconds since the epoch.
	if (typeof resetsAt !== 'undefined') {
		limit.resetsAt = Temporal.Instant.fromEpochMilliseconds(resetsAt * 1000).toString();
	}

	return limit;
}

interface Observed {
	readonly init: SDKSystemMessage | undefined;
	readonly result: SDKResultMessage | undefined;
}

export function describeSession({ init, result }: Observed) {
	const description: Writable<HarnessDescription> = { errors: errorsOf(result) };

	if (typeof init !== 'undefined') description.model = init.model;

	if (typeof result !== 'undefined') {
		description.outcome = result.subtype;
		description.turns = result.num_turns;
		description.durationMs = result.duration_ms;
	}

	return description;
}

function errorsOf(result: SDKResultMessage | undefined) {
	if (typeof result === 'undefined') return ['The session ended without a result.'];
	if (result.subtype === 'success') return result.is_error ? [result.result] : [];
	return result.errors;
}
