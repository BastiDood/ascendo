import { describe, expect, test } from 'vitest';

import { Ledger } from './ledger.ts';

describe(Ledger, () => {
	test('sums the tokens of every model and the cost of each kind', () => {
		expect.assertions(1);

		const ledger = new Ledger();
		ledger.add('agent', { costUsd: 0.5, usage: { opus: tokens(10), haiku: tokens(2) } });
		ledger.add('agent', { costUsd: 0.25, usage: { opus: tokens(1) } });

		expect(ledger.totals.agent).toStrictEqual({
			inputTokens: 13,
			outputTokens: 26,
			cacheReadInputTokens: 130,
			cacheCreationInputTokens: 39,
			costUsd: 0.75,
		});
	});

	test('counts running totals once and leaves out what the earlier messages spent', () => {
		expect.assertions(1);

		const ledger = new Ledger();
		const report = ledger.meter('agent', { usage: { opus: tokens(10) } });
		report({ usage: { opus: tokens(15) } });
		report({ usage: { opus: tokens(18) } });
		expect(ledger.totals.agent).toMatchObject({ inputTokens: 8 });
	});

	test('leaves out the cost of a kind with a session without a cost and keeps the other kind', () => {
		expect.assertions(2);

		const ledger = new Ledger();
		ledger.add('judge', { costUsd: 0.5, usage: { opus: tokens(1) } });
		ledger.add('judge', { usage: { gpt: tokens(1) } });
		ledger.add('agent', { costUsd: 0.25, usage: { opus: tokens(1) } });

		const { judge, agent } = ledger.totals;
		expect(judge).not.toHaveProperty('costUsd');
		expect(agent).toHaveProperty('costUsd', 0.25);
	});
});

function tokens(input: number) {
	return {
		inputTokens: input,
		outputTokens: 2 * input,
		cacheReadInputTokens: 10 * input,
		cacheCreationInputTokens: 3 * input,
	};
}
