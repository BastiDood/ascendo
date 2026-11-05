import { describe, expect, test } from 'vitest';

import { passAtK, passHatK, scoreRun, summarize, summarizeSuite } from './score.ts';

describe('run scoring', () => {
	test('takes the weighted mean of the grader scores', () => {
		expect.assertions(1);

		const run = scoreRun(
			[
				{ id: 'cites-issue', weight: 1, required: false, score: 1 },
				{ id: 'fetches-once', weight: 3, required: false, score: 0 },
			],
			1,
		);

		expect(run).toStrictEqual({ score: 0.25, passed: false });
	});

	test('sets the score to 0 when a required grader is below 1', () => {
		expect.assertions(1);

		const run = scoreRun(
			[
				{ id: 'names-owner', weight: 1, required: true, score: 0.5 },
				{ id: 'cites-issue', weight: 1, required: false, score: 1 },
			],
			0.5,
		);

		expect(run).toStrictEqual({ score: 0, passed: false });
	});

	test('scores a run without graders as 0', () => {
		expect.assertions(1);

		expect(scoreRun([], 1)).toStrictEqual({ score: 0, passed: false });
	});
});

describe('pass rates', () => {
	test('computes pass@k and pass^k from the runs and the passes', () => {
		expect.assertions(4);

		expect(passAtK({ runs: 3, passes: 1, k: 1 })).toBeCloseTo(1 / 3);
		expect(passAtK({ runs: 3, passes: 1, k: 3 })).toBe(1);
		expect(passHatK({ runs: 3, passes: 2, k: 2 })).toBeCloseTo(1 / 3);
		expect(passHatK({ runs: 3, passes: 2, k: 3 })).toBe(0);
	});

	test('summarizes the scores of all runs of a task with pass@k and pass^k for each k', () => {
		expect.assertions(4);

		const { runs, passes, mean, passAtK: atK, passHatK: hatK } = summarize([1, 0.5, 1], 1);

		expect([runs, passes]).toStrictEqual([3, 2]);
		expect(mean).toBeCloseTo(2.5 / 3);
		expect(atK.map(value => value.toFixed(4))).toStrictEqual(['0.6667', '1.0000', '1.0000']);
		expect(hatK.map(value => value.toFixed(4))).toStrictEqual(['0.6667', '0.3333', '0.0000']);
	});
});

describe('suite summary', () => {
	test('weighs every task equally across the mean, pass@k, and pass^k', () => {
		expect.assertions(1);

		const suite = summarizeSuite([summarize([1, 1], 1), summarize([0, 1], 1)]);

		expect(suite).toStrictEqual({
			tasks: 2,
			mean: 0.75,
			passAtK: [0.75, 1],
			passHatK: [0.75, 0.5],
		});
	});
});
