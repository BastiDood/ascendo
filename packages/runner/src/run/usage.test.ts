import { describe, expect, test } from 'vitest';

import type { TokenUsage } from '#session/index.ts';

import { Meter } from './usage.ts';

describe(Meter, () => {
	test('sums the tokens and the costs of every model', () => {
		expect.assertions(1);

		const meter = new Meter();
		meter.add({ costUsd: 0.5, usage: usageOf({ opus: tokens(10), haiku: tokens(2) }) });
		meter.add({ costUsd: 0.25, usage: usageOf({ opus: tokens(1) }) });

		expect(meter.totals).toStrictEqual({
			inputTokens: 13,
			outputTokens: 26,
			cacheReadInputTokens: 130,
			cacheCreationInputTokens: 39,
			costUsd: 0.75,
		});
	});

	test('counts running totals once and leaves out what the earlier messages spent', () => {
		expect.assertions(1);

		const meter = new Meter();
		const report = meter.start({ usage: usageOf({ opus: tokens(10) }) });
		report({ usage: usageOf({ opus: tokens(15) }) });
		report({ usage: usageOf({ opus: tokens(18) }) });
		expect(meter.totals).toMatchObject({ inputTokens: 8 });
	});

	test('one session without a cost leaves the cost unknown', () => {
		expect.assertions(1);

		const meter = new Meter();
		meter.add({ costUsd: 0.5, usage: usageOf({ opus: tokens(1) }) });
		meter.add({ usage: usageOf({ gpt: tokens(1) }) });
		expect(meter.totals).not.toHaveProperty('costUsd');
	});
});

function usageOf(usage: Record<string, TokenUsage>) {
	return new Map(Object.entries(usage));
}

function tokens(input: number) {
	return {
		inputTokens: input,
		outputTokens: 2 * input,
		cacheReadInputTokens: 10 * input,
		cacheCreationInputTokens: 3 * input,
	};
}
