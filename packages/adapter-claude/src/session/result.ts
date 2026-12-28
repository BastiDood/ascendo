import type {
	SDKRateLimitInfo,
	SDKResultMessage,
	SDKResultSuccess,
	SDKSystemMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { HarnessDescription, RateLimit, TokenUsage, Totals } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

/** The cost and the tokens of the result, which also cover what a resumed transcript carried. */
export function reportedTotals({ total_cost_usd: costUsd, modelUsage }: SDKResultMessage) {
	const usage = new Map<string, TokenUsage>();
	for (const [
		model,
		{ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens },
	] of Object.entries(modelUsage)) {
		usage.set(model, {
			inputTokens,
			outputTokens,
			cacheReadInputTokens,
			cacheCreationInputTokens,
		});
	}
	return { costUsd, usage } satisfies Totals;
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
		if (result.subtype === 'success' && typeof result.ttft_ms === 'number') {
			description.firstTokenMs = result.ttft_ms;
		}
	}
	if (typeof init !== 'undefined' && typeof result !== 'undefined') {
		const { [init.model]: main } = result.modelUsage;
		if (typeof main !== 'undefined') description.contextWindow = main.contextWindow;
	}

	return description;
}

function errorsOf(result: SDKResultMessage | undefined) {
	if (typeof result === 'undefined') return ['The session ended without a result.'];
	if (result.subtype === 'success') return result.is_error ? errorsOfFailure(result) : [];
	return result.errors;
}

/**
 * A failed result holds the error text, or the final assistant text when auto mode refused actions
 * that its safety check could not judge. The errors then name each such action instead.
 */
export function errorsOfFailure({
	result,
	permission_denials: denials,
}: Pick<SDKResultSuccess, 'permission_denials' | 'result'>) {
	const unchecked = denials.reduce<string[]>(
		(errors, { tool_name: tool, auto_mode_unchecked: reason }) => {
			if (typeof reason === 'string') {
				errors.push(`Auto mode could not check \`${tool}\` (${reason}).`);
			}
			return errors;
		},
		[],
	);
	return unchecked.length > 0 ? unchecked : [result];
}
