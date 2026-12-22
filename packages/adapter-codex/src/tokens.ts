import type { TokenUsage } from '@ascendo/core';

interface CodexUsage {
	readonly input_tokens: number;
	readonly cached_input_tokens: number;
	readonly cache_write_input_tokens: number;
	readonly output_tokens: number;
}

/**
 * Codex counts the cached and the newly cached input tokens in `input_tokens`. The rest is therefore
 * the input that no cache holds. `output_tokens` already holds the reasoning tokens.
 */
export function tokensOf({
	input_tokens: input,
	cached_input_tokens: cached,
	cache_write_input_tokens: written,
	output_tokens: output,
}: CodexUsage) {
	return {
		inputTokens: Math.max(0, input - cached - written),
		outputTokens: output,
		cacheReadInputTokens: cached,
		cacheCreationInputTokens: written,
	} satisfies TokenUsage;
}
