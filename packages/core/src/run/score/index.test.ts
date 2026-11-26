import { describe, expect, test } from 'vitest';

import {
	ablate,
	scoreRun,
	summarize,
	summarizeSuite,
	summarizeTasks,
	type ScoredRun,
} from './index.ts';

describe('run scoring', () => {
	test('takes the weighted mean of the grader scores', () => {
		expect.assertions(1);

		const run = scoreRun([
			{ id: 'cites-issue', weight: 1, required: false, score: 1 },
			{ id: 'fetches-once', weight: 3, required: false, score: 0 },
		]);

		expect(run).toStrictEqual({ score: 0.25, passed: false });
	});

	test('sets the score to 0 when a required grader is below 1', () => {
		expect.assertions(1);

		const run = scoreRun([
			{ id: 'names-owner', weight: 1, required: true, score: 0.5 },
			{ id: 'cites-issue', weight: 1, required: false, score: 1 },
		]);

		expect(run).toStrictEqual({ score: 0, passed: false });
	});

	test('scores a run without graders as 0', () => {
		expect.assertions(1);

		expect(scoreRun([])).toStrictEqual({ score: 0, passed: false });
	});
});

describe('pass rates', () => {
	test('summarizes the scores of all runs of a task with pass@k and pass^k for each k', () => {
		expect.assertions(4);

		const { runs, passes, mean, passAtK: atK, passHatK: hatK } = summarize([1, 0.5, 1]);

		expect([runs, passes]).toStrictEqual([3, 2]);
		expect(mean).toBeCloseTo(2.5 / 3);
		expect(atK.map(value => value.toFixed(4))).toStrictEqual(['0.6667', '1.0000', '1.0000']);
		expect(hatK.map(value => value.toFixed(4))).toStrictEqual(['0.6667', '0.3333', '0.0000']);
	});
});

describe('suite summary', () => {
	test('weighs every task equally across the mean, pass@k, and pass^k', () => {
		expect.assertions(1);

		const suite = summarizeSuite([
			{ id: 'a', summary: summarize([1, 1]) },
			{ id: 'b', summary: summarize([0, 1]) },
		]);

		expect(suite).toStrictEqual({
			tasks: 2,
			excluded: [],
			mean: 0.75,
			passAtK: [0.75, 1],
			passHatK: [0.75, 0.5],
		});
	});

	test('leaves out and names a task without a usable run', () => {
		expect.assertions(1);

		const suite = summarizeSuite([
			{ id: 'a', summary: summarize([1, 1]) },
			{ id: 'b', summary: summarize([]) },
		]);

		expect(suite).toStrictEqual({
			tasks: 1,
			excluded: ['b'],
			mean: 1,
			passAtK: [1, 1],
			passHatK: [1, 1],
		});
	});
});

describe(ablate, () => {
	test('classifies each task against its baseline and counts the classes', () => {
		expect.assertions(2);

		const runs = [
			{ task: 'a', arm: 'plugin', usable: true, score: 1, graders: [], triggers: [] },
			{ task: 'a', arm: 'baseline', usable: true, score: 0, graders: [], triggers: [] },
			{ task: 'b', arm: 'plugin', usable: true, score: 1, graders: [], triggers: [] },
		] satisfies ScoredRun[];
		const tasks = summarizeTasks(
			[
				{ id: 'a', triggers: [] },
				{ id: 'b', triggers: [] },
			],
			runs,
		);

		const { tasks: ablated, suite } = ablate(tasks, runs);

		expect(ablated.map(({ ablation }) => ablation.class)).toStrictEqual([
			'DECISIVE',
			'INCONCLUSIVE',
		]);
		expect(suite.classes).toStrictEqual({
			REGRESSION: 0,
			FLAKY: 0,
			INCONCLUSIVE: 1,
			INERT: 0,
			IMPROVEMENT: 0,
			DECISIVE: 1,
		});
	});
});

describe('summaries without a usable run', () => {
	test('leave the mean out of the task and of the suite', () => {
		expect.assertions(2);

		const empty = summarize([]);

		expect(empty).toStrictEqual({ runs: 0, passes: 0, passAtK: [], passHatK: [] });
		expect(summarizeSuite([{ id: 'a', summary: empty }])).toStrictEqual({
			tasks: 0,
			excluded: ['a'],
			passAtK: [],
			passHatK: [],
		});
	});
});
