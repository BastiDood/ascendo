import { describe, expect, test } from 'vitest';

import { ownTotals } from './session.ts';

describe(ownTotals, () => {
	test('subtracts what the resumed transcript carried, and drops a model that only it used', () => {
		expect.assertions(1);

		const carried = { costUsd: 0.25, usage: { haiku: tokens(10, 100), title: tokens(5, 0) } };
		const reported = {
			costUsd: 1,
			usage: { haiku: { ...tokens(12, 300), outputTokens: 10 }, title: tokens(5, 0) },
		};

		expect(ownTotals(reported, carried)).toStrictEqual({
			costUsd: 0.75,
			usage: {
				haiku: {
					inputTokens: 2,
					outputTokens: 6,
					cacheReadInputTokens: 200,
					cacheCreationInputTokens: 0,
				},
			},
		});
	});
});

function tokens(input: number, read: number) {
	return {
		inputTokens: input,
		outputTokens: 4,
		cacheReadInputTokens: read,
		cacheCreationInputTokens: 0,
	};
}
