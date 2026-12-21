import { assert, describe, expect, test } from 'vitest';

import { castVotes, judgeDigests, tally } from './judge.ts';

describe(castVotes, () => {
	test.for([
		{ order: 'first-then-parallel', initial: [1] },
		{ order: 'parallel', initial: [1, 2, 3] },
	] as const)('preserves Vote order under $order', async ({ order, initial }) => {
		expect.assertions(2);
		const gates = Array.from({ length: 3 }, () => Promise.withResolvers<number>());
		const started: number[] = [];
		const result = castVotes(3, order, async vote => {
			started.push(vote);
			const gate = gates[vote - 1];
			assert(typeof gate !== 'undefined');
			return await gate.promise;
		});
		expect(started).toStrictEqual(initial);
		for (const [index, gate] of gates.entries().toArray().reverse()) {
			gate.resolve(index + 1);
		}
		await expect(result).resolves.toStrictEqual([1, 2, 3]);
	});

	test('stops after a failed first Vote when the others depend on it', async () => {
		expect.assertions(2);
		const started: number[] = [];
		await expect(
			castVotes(3, 'first-then-parallel', vote => {
				started.push(vote);
				throw new Error('failed');
			}),
		).rejects.toThrow('failed');
		expect(started).toStrictEqual([1]);
	});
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
		expect.assertions(4);

		const judge = {
			id: 'fruits',
			frontMatter: {
				zeroOnFailure: false,
				maxFailureRate: null,
				limitSource: null,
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
		};

		const claude = judgeDigests({ harness: 'claude', settings: {} });
		const codex = judgeDigests({ harness: 'codex', settings: {} });
		const { ballot, keys } = claude.get(judge);
		const { ballot: other, keys: otherKeys } = codex.get(judge);
		expect(ballot).toMatchObject({
			overrides: { effort: 'high' },
			votes: 3,
		});
		expect(other).toMatchObject({
			overrides: {},
			votes: 3,
		});
		expect(otherKeys.get('session')).not.toBe(keys.get('session'));
		const { keys: rescored } = claude.get({
			...judge,
			frontMatter: {
				...judge.frontMatter,
				weight: 0,
				zeroOnFailure: true,
				maxFailureRate: { failures: 1, per: 3 },
				limitSource: '+config.ts',
				comparisons: {
					...judge.frontMatter.comparisons,
					minPassRateChange: { source: '+config.ts', limit: { passes: 1, per: 7 } },
				},
			},
		});
		expect(rescored.get('session')).toBe(keys.get('session'));
	});

	test('shares the Judge digest across Attempts and separates Session Keys', () => {
		expect.assertions(4);
		const judges = judgeDigests({ harness: 'stub', settings: {} });
		const judge = {
			id: 'answer.md',
			frontMatter: {
				zeroOnFailure: false,
				maxFailureRate: null,
				limitSource: null,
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
		};
		const original = judges.get(judge);
		const { digest, keys } = judges.get({ ...judge, rubric: 'Is the answer correct?' });
		expect(judges.get(judge)).toBe(original);
		expect(original.keys.get('first')).not.toBe(original.keys.get('second'));
		expect(digest).not.toBe(original.digest);
		expect(keys.get('first')).not.toBe(original.keys.get('first'));
	});
});
