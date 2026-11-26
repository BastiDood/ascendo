import { describe, expect, test } from 'vitest';

import { resolveJudge, tally } from './judge.ts';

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

describe('judge settings resolution', () => {
	test('lets the front matter of a judge override the judge settings', () => {
		expect.assertions(1);

		const judge = resolveJudge(
			{ model: 'opus', effort: 'low' },
			{ effort: 'high', votes: 3, weight: 2, required: false },
		);

		expect(judge).toStrictEqual({ settings: { model: 'opus', effort: 'high' }, votes: 3 });
	});
});
