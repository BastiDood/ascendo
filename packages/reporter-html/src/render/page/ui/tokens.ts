import type { KindTotals } from '@ascendo/reporter';
import { fsum } from 'd3-array';

export const TOKENS = [
	{ key: 'inputTokens', label: 'Input', fill: 'bg-series-1' },
	{ key: 'cacheReadInputTokens', label: 'Cache Read', fill: 'bg-series-2' },
	{ key: 'cacheCreationInputTokens', label: 'Cache Write', fill: 'bg-series-3' },
	{ key: 'outputTokens', label: 'Output', fill: 'bg-series-4' },
] as const;

/** All token categories for a model or a kind of Session. */
export function tokenCount(totals: KindTotals) {
	return fsum(TOKENS, ({ key }) => totals[key]);
}
