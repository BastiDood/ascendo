import { describe, expect, test } from 'vitest';

import { judgeInputs, tally } from './judge.ts';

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
	test('selects the active Harness overrides and omits scoring and enforcement from Votes', () => {
		expect.assertions(3);

		const judge = {
			id: 'fruits',
			frontMatter: { zeroOnFailure: false, propagateOnFailure: false, votes: 3, weight: 2 },
			overrides: new Map([
				['claude', { effort: 'high' }],
				['codex', {}],
			]),
			rubric: 'Is it ripe?',
		};

		const claude = { harness: 'claude', settings: {} };
		const inputs = judgeInputs(claude, judge);
		expect(inputs).toMatchObject({
			overrides: { effort: 'high' },
			votes: 3,
		});
		expect(judgeInputs({ harness: 'codex', settings: {} }, judge)).toMatchObject({
			overrides: {},
			votes: 3,
		});
		expect(
			judgeInputs(claude, {
				...judge,
				frontMatter: {
					...judge.frontMatter,
					weight: 0,
					zeroOnFailure: true,
					propagateOnFailure: true,
				},
			}),
		).toStrictEqual(inputs);
	});
});
