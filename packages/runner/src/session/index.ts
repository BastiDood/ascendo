import { addUsage } from '@ascendo/adapter/evidence';
import {
	type ExcerptId,
	type HarnessDescription,
	SessionDescription,
	type TokenUsage,
	Totals,
} from '@ascendo/core/harness';
import { z } from 'zod';

export { SessionDescription, Totals };
export type { HarnessDescription, TokenUsage };

export const StoredExcerptId = z.templateLiteral([
	z.string(),
	':',
	z.enum(['file', 'front', 'body']),
	':',
	z.string(),
]) satisfies z.ZodType<ExcerptId>;

const { costUsd: _, usage: __, ...described } = SessionDescription.shape;
/** What a harness itself describes. The Runner adds what the session spent. */
export const ReportedDescription = z.strictObject(described);

/** An errored session is graded like a completed one. No summary counts it. No later run reuses it. */
export function statusOf(errors: SessionDescription['errors']) {
	return errors.length === 0 ? 'completed' : 'errored';
}

/** What the reported totals of a session count wrongly. */
export interface Corrections {
	/** What the messages before the session spent. */
	readonly carried?: Totals;
	/** What the subagents spent when the totals leave them out. */
	readonly delegated?: Totals;
}

/** The description with the cost and the tokens of the session itself. */
export function describeSession(
	description: HarnessDescription,
	reported: Totals | undefined,
	{ carried, delegated }: Corrections = {},
) {
	if (typeof reported === 'undefined') return description;

	const own = ownTotals(reported, carried);
	return {
		...description,
		...(typeof delegated === 'undefined' ? own : withDelegated(own, delegated)),
	} satisfies SessionDescription;
}

/** Some harnesses report the totals of the main thread only. */
export function withDelegated(own: Totals, { usage: delegated }: Totals) {
	let { usage } = own;
	for (const [model, tokens] of Object.entries(delegated)) {
		usage = addUsage(usage, model, tokens);
	}
	return { ...own, usage } satisfies Totals;
}

/** The tokens that one model spent in a session. */
type ModelUsage = readonly [model: string, tokens: TokenUsage];

/**
 * A resumed or forked session continues from the totals that its transcript saved, so that its own
 * spend is the difference. A model that only the transcript used drops out. The own cost is known
 * only when both totals give one.
 */
export function ownTotals(reported: Totals, carried?: Totals) {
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
