import { describe, expect, test } from 'vitest';

import type { Judge } from '#suite/discover/index.ts';

import { judgeDigests, SYSTEM_PROMPT, tally } from './judge.ts';

test('the shared instructions explain how to order steps within and across agents', () => {
	expect.assertions(3);
	expect(SYSTEM_PROMPT).toContain('A.order.end < B.order.start');
	expect(SYSTEM_PROMPT).toContain('order < B.order.start');
	expect(SYSTEM_PROMPT).toContain('agents[A.agentId] >= A.order.end');
});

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
		expect.assertions(6);

		const judge = {
			id: 'fruits',
			frontMatter: {
				zeroOnFailure: false,
				blockOnFailure: false,
				reliability: null,
				resolution: null,
				comparisons: {
					minPassRateChange: null,
					maxPassRateDrop: null,
					maxEffectDrop: null,
				},
				votes: 3,
				weight: 2,
			},
			overrides: new Map([
				['claude', { effort: 'high' }],
				['codex', {}],
			]),
			rubric: 'Is it ripe?',
		} satisfies Judge;

		const claude = judgeDigests({ harness: 'claude', runtime: 'claude', settings: {} });
		const codex = judgeDigests({ harness: 'codex', runtime: 'codex', settings: {} });
		const { ballot, digest } = claude.get(judge);
		const { ballot: other, digest: otherDigest } = codex.get(judge);
		expect(ballot).toMatchObject({
			prompt: '<grading_criteria>\n\nIs it ripe?\n\n</grading_criteria>',
			settings: { effort: 'high' },
			votes: 3,
		});
		expect(other).toMatchObject({
			settings: {},
			votes: 3,
		});
		expect(otherDigest).not.toBe(digest);

		const defaults = { harness: 'claude', runtime: 'claude', settings: { effort: 'low' } };
		const { digest: shadowed } = judgeDigests(defaults).get(judge);
		const { digest: switched } = judgeDigests({ ...defaults, runtime: 'codex' }).get(judge);
		expect(shadowed).toBe(digest);
		expect(switched).not.toBe(digest);

		const changed = {
			...judge,
			frontMatter: {
				...judge.frontMatter,
				weight: 0,
				zeroOnFailure: true,
				blockOnFailure: true,
				reliability: {
					policy: 'maxFailureRate',
					source: '+config.ts',
					limit: { failures: 1, per: 3 },
				},
				resolution: {
					policy: 'minResolutionRate',
					source: '+config.ts',
					limit: { resolved: 2, per: 3 },
				},
				comparisons: {
					...judge.frontMatter.comparisons,
					minPassRateChange: { source: '+config.ts', limit: { passes: 1, per: 7 } },
				},
			},
		} satisfies Judge;
		const { digest: rescored } = claude.get(changed);
		expect(rescored).toBe(digest);
	});

	test('computes each digest once and changes it with the rubric', () => {
		expect.assertions(2);
		const judges = judgeDigests({ harness: 'stub', runtime: 'stub', settings: {} });
		const judge = {
			id: 'answer.md',
			frontMatter: {
				zeroOnFailure: false,
				blockOnFailure: false,
				reliability: null,
				resolution: null,
				comparisons: {
					minPassRateChange: null,
					maxPassRateDrop: null,
					maxEffectDrop: null,
				},
				votes: 1,
				weight: 1,
			},
			overrides: new Map([['stub', {}]]),
			rubric: 'Is the answer complete?',
		} satisfies Judge;
		const original = judges.get(judge);
		const { digest } = judges.get({ ...judge, rubric: 'Is the answer correct?' });
		expect(judges.get(judge)).toBe(original);
		expect(digest).not.toBe(original.digest);
	});
});
