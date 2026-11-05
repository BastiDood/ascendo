import { describe, expect, test } from 'vitest';

import { tally } from './judge.ts';

describe('judge votes', () => {
	test('scores the fraction of PASS votes and keeps the reason of every vote', () => {
		expect.assertions(1);

		const outcome = tally([
			{ verdict: 'PASS', rationale: 'Names 4820 and lee.' },
			{ verdict: 'FAIL', rationale: 'Uses three sentences.' },
			{ verdict: 'PASS', rationale: 'Short and direct.' },
		]);

		expect(outcome).toStrictEqual({
			score: 2 / 3,
			rationale:
				'PASS: Names 4820 and lee.\nFAIL: Uses three sentences.\nPASS: Short and direct.',
		});
	});
});
