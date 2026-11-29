import { describe, expect, test } from 'vitest';

import { resolveJudge, tally } from './judge.ts';

describe('judge votes', () => {
	test('passes on a strict majority of PASS votes and keeps the reason of every vote', () => {
		expect.assertions(1);

		const outcome = tally([
			{ verdict: 'PASS', rationale: 'Names 4820 and lee.' },
			{ verdict: 'FAIL', rationale: 'Uses three sentences.' },
			{ verdict: 'PASS', rationale: 'Short and direct.' },
		]);

		expect(outcome).toStrictEqual({
			score: 1,
			rationale:
				'PASS: Names 4820 and lee.\nFAIL: Uses three sentences.\nPASS: Short and direct.',
		});
	});

	test('fails on a tie', () => {
		expect.assertions(1);

		const { score } = tally([
			{ verdict: 'PASS', rationale: 'Names 4820.' },
			{ verdict: 'FAIL', rationale: 'Omits the assignee.' },
		]);

		expect(score).toBe(0);
	});
});

describe('judge settings resolution', () => {
	test('takes the section of the judge harness from the front matter of a judge', () => {
		expect.assertions(2);

		const judge = {
			id: 'fruits',
			frontMatter: { votes: 3, weight: 2, required: false },
			overrides: { claude: { effort: 'high' } },
			rubric: 'Is it ripe?',
		};

		expect(resolveJudge('claude', judge)).toStrictEqual({
			overrides: { effort: 'high' },
			votes: 3,
		});
		expect(resolveJudge('codex', judge)).toStrictEqual({ overrides: {}, votes: 3 });
	});
});
