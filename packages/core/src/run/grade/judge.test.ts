import { describe, expect, test } from 'vitest';

import { resolveJudge, tally } from './judge.ts';

describe('judge votes', () => {
	test('uses the sole Vote as the score', () => {
		expect.assertions(2);
		expect(tally([{ verdict: 'PASS', rationale: 'Names the issue.' }])).toBe(1);
		expect(tally([{ verdict: 'FAIL', rationale: 'Omits the issue.' }])).toBe(0);
	});

	test('passes on a strict majority of PASS votes', () => {
		expect.assertions(1);

		const score = tally([
			{ verdict: 'PASS', rationale: 'Names 4820 and lee.' },
			{ verdict: 'FAIL', rationale: 'Uses three sentences.' },
			{ verdict: 'PASS', rationale: 'Short and direct.' },
		]);

		expect(score).toBe(1);
	});

	test('fails on a tie', () => {
		expect.assertions(1);

		const score = tally([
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
			frontMatter: { zeroOnFailure: false, propagateOnFailure: false, votes: 3, weight: 2 },
			overrides: new Map([
				['claude', { effort: 'high' }],
				['codex', {}],
			]),
			rubric: 'Is it ripe?',
		};

		expect(resolveJudge('claude', judge)).toStrictEqual({
			overrides: { effort: 'high' },
			votes: 3,
		});
		expect(resolveJudge('codex', judge)).toStrictEqual({ overrides: {}, votes: 3 });
	});
});
