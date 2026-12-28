import { describe, expect, test } from 'vitest';

import { describeSession, ownTotals, type TokenUsage } from './index.ts';

describe(ownTotals, () => {
	test('subtracts what the resumed transcript carried and drops a model that only it used', () => {
		expect.assertions(1);

		const carried = {
			costUsd: 0.25,
			usage: usageOf({ haiku: tokens(10, 100), title: tokens(5, 0) }),
		};
		const reported = {
			costUsd: 1,
			usage: usageOf({
				haiku: { ...tokens(12, 300), outputTokens: 10 },
				title: tokens(5, 0),
			}),
		};

		expect(ownTotals(reported, carried)).toStrictEqual({
			costUsd: 0.75,
			usage: usageOf({
				haiku: {
					inputTokens: 2,
					outputTokens: 6,
					cacheReadInputTokens: 200,
					cacheCreationInputTokens: 0,
				},
			}),
		});
	});

	test('counts a model whose name is an inherited property', () => {
		expect.assertions(1);

		const reported = { usage: usageOf({ constructor: tokens(12, 300) }) };
		const carried = { usage: usageOf({ haiku: tokens(10, 100) }) };
		expect(ownTotals(reported, carried)).toStrictEqual(reported);
	});

	test('leaves the own cost out when either side has no cost', () => {
		expect.assertions(2);

		const priced = { costUsd: 1, usage: usageOf({ haiku: tokens(12, 300) }) };
		const unpriced = { usage: usageOf({ haiku: tokens(10, 100) }) };
		expect(ownTotals(priced, unpriced)).not.toHaveProperty('costUsd');
		expect(ownTotals(unpriced, { ...unpriced, costUsd: 0.25 })).toStrictEqual({
			usage: new Map<string, never>(),
		});
	});
});

test('adds what subagents spent after it subtracts what the earlier messages spent', () => {
	expect.assertions(1);

	const reported = { usage: usageOf({ large: tokens(15, 100) }) };
	const carried = { usage: usageOf({ large: tokens(10, 60) }) };
	const delegated = { usage: usageOf({ large: tokens(4, 1), small: tokens(3, 2) }) };
	expect(describeSession({ errors: [] }, reported, { carried, delegated })).toStrictEqual({
		errors: [],
		usage: { large: tokens(9, 41), small: tokens(3, 2) },
	});
});

function usageOf(usage: Record<string, TokenUsage>) {
	return new Map(Object.entries(usage));
}

function tokens(input: number, read: number) {
	return {
		inputTokens: input,
		outputTokens: 4,
		cacheReadInputTokens: read,
		cacheCreationInputTokens: 0,
	};
}
