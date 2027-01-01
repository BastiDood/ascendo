import {
	graderComparisons,
	pluginReadings,
	scoreDrops,
	type Declaration,
	type InterruptedRun,
	type ScoredRun,
} from '@ascendo/reporter';
import { assert, describe, expect, test } from 'vitest';

import { compareCases, summarize } from './index.ts';

const SKILL = { plugin: 'p', kind: 'skill', name: 'triage' } as const;
const FRESH = { baseline: 1, plugin: 1 };
const REFUND = { refund: { runs: 1, total: 0, fresh: FRESH } };
const DETAILS = {
	passes: 3,
	triggers: { runs: 5, checked: [], expected: [], unexpected: [] },
};

describe(graderComparisons, () => {
	test('rounds each value in Changes Since Pin once after subtracting the exact effects', () => {
		expect.assertions(1);
		const entry = summary('refund', [], []);
		const id = 'amount.ts';
		const baseline = {
			...entry.baseline,
			graders: [{ id, summary: summarize([0, 0, 0, 0, 0]) }],
		};
		const plugin = { ...entry.plugin, graders: [{ id, summary: summarize([1, 0, 0, 0, 0]) }] };
		const cases = { refund: { runs: 32, total: 7, fresh: FRESH } };
		const refund = {
			baseline: [{ id, passes: 0, total: 0, runs: 32 }],
			plugin: [{ id, passes: 7, total: 7, runs: 32 }],
		};

		expect(
			graderComparisons({ ...entry, baseline, plugin }, { cases, graders: { refund } }),
		).toMatchObject([{ effectChange: { passRateChange: -3 / 160 } }]);
	});

	test('a Condition without a new Run did not change since the Pin', () => {
		expect.assertions(1);
		const id = 'amount.ts';
		const plugin = { graders: [{ id, summary: summarize([1, 0]) }] };
		const entry = summary('refund', [], []);
		const [row] = graderComparisons(
			{ ...entry, plugin: { ...entry.plugin, ...plugin } },
			{
				cases: { refund: { runs: 4, total: 3, fresh: { baseline: 0, plugin: 0 } } },
				graders: {
					refund: { baseline: [], plugin: [{ id, passes: 3, total: 3, runs: 4 }] },
				},
			},
		);
		expect(row).toMatchObject({
			plugin: { passes: 1, runs: 2 },
			compared: { plugin: { passes: 3, runs: 4 } },
			sincePin: { plugin: { passRateChange: 0, meanChange: 0 } },
		});
	});

	test('keeps cleared comparisons visible without a completed Run', () => {
		expect.assertions(1);
		const entry = summary('refund', [], []);
		const comparisons = [
			{
				grader: 'refund.ts',
				source: '+config.ts',
				policy: 'maxEffectDrop',
				limit: null,
				decision: 'cleared',
			},
		] as const;
		const enforcement = { ...entry.enforcement, comparisons };
		expect(graderComparisons({ ...entry, enforcement })).toStrictEqual([
			{ id: 'refund.ts', allowances: [] },
		]);
	});

	test('compares gains across different Run counts and keeps partial credit distinct', () => {
		expect.assertions(3);

		const entry = summary('refund', [0, 1], [1, 1]);
		const baseline = {
			...entry.baseline,
			graders: [{ id: 'amount', summary: summarize([0, 1]) }],
		};
		const plugin = { ...entry.plugin, graders: [{ id: 'amount', summary: summarize([1, 1]) }] };

		const previous = {
			baseline: [{ id: 'amount', runs: 4, passes: 1, total: 2 }],
			plugin: [{ id: 'amount', runs: 4, passes: 4, total: 4 }],
		};
		const current = { ...entry, baseline, plugin };

		expect(
			graderComparisons(current, { cases: REFUND, graders: { refund: previous } }),
		).toMatchObject([
			{
				id: 'amount',
				sincePin: {
					baseline: { meanChange: 0, passRateChange: 0.25 },
					plugin: { meanChange: 0, passRateChange: 0 },
				},
				effectChange: { passRateChange: -0.25, meanChange: 0 },
				pinned: { change: { passRateChange: 0.75, meanChange: 0.5 } },
			},
		]);

		const [row] = graderComparisons(current, {
			cases: REFUND,
			graders: { refund: { ...previous, baseline: [] } },
		});

		assert(typeof row !== 'undefined');

		expect(row.sincePin).toStrictEqual({
			plugin: { meanChange: 0, passRateChange: 0 },
		});
		expect(row).not.toHaveProperty('effectChange');
	});

	test('matches Graders by ID when mean scores rise and pass rates fall', () => {
		expect.assertions(1);
		const entry = summary('refund', [1, 0], [1, 1, 1, 0]);
		const baseline = {
			...entry.baseline,
			graders: [
				{ id: 'amount.ts', summary: summarize([0, 0]) },
				{ id: 'reply.md', summary: summarize([1, 0]) },
			],
		};
		const plugin = {
			...entry.plugin,
			graders: [
				{ id: 'reply.md', summary: summarize([1, 0.5, 0.75, 0.75]) },
				{ id: 'amount.ts', summary: summarize([1, 1, 1, 0]) },
			],
		};
		expect(graderComparisons({ ...entry, baseline, plugin })).toMatchObject([
			{ id: 'amount.ts', change: { passRateChange: 0.75 } },
			{
				id: 'reply.md',
				baseline: { passes: 1, runs: 2 },
				plugin: { passes: 1, runs: 4 },
				change: { passRateChange: -0.25, meanChange: 0.25 },
			},
		]);
	});

	test('keeps each Grader requirement on its own row without a completed sample', () => {
		expect.assertions(1);
		const entry = summary('refund', [], []);
		const finding = {
			grader: 'approval.ts',
			source: '+config.ts',
			runs: 3,
			policy: 'maxFailureRate' as const,
			limit: { failures: 0, per: 1 },
			unavailable: [2],
			interrupted: 0,
			misses: [1],
			incomplete: [2, 3],
		};
		const cleared = {
			grader: 'approval.ts',
			source: '+config.ts',
			policy: 'minResolutionRate',
		} satisfies Declaration;
		const other = { ...finding, grader: 'amount.ts' };
		const enforcement = {
			blocked: [],
			cleared: [cleared],
			passed: [other],
			failed: [finding],
			unresolved: [],
			comparisons: [],
		};
		expect(graderComparisons({ ...entry, enforcement })).toStrictEqual([
			{ id: 'amount.ts', allowances: [{ ...other, decision: 'passed' }] },
			{
				id: 'approval.ts',
				allowances: [
					{ ...finding, decision: 'failed' },
					{ ...cleared, decision: 'cleared' },
				],
			},
		]);
	});

	test('keeps a one-sided result distinct from an observed tie', () => {
		expect.assertions(3);
		const entry = summary('refund', [0], [0]);
		const measured = summarize([0]);
		const side = {
			...entry.plugin,
			graders: [{ id: 'amount.ts', summary: measured }],
		};
		const empty = summary('refund', [], []);
		expect(graderComparisons({ ...empty, baseline: side })).toStrictEqual([
			{ id: 'amount.ts', allowances: [], baseline: measured },
		]);
		expect(graderComparisons({ ...empty, plugin: side })).toStrictEqual([
			{ id: 'amount.ts', allowances: [], plugin: measured },
		]);
		expect(graderComparisons({ ...entry, plugin: side, baseline: side })).toMatchObject([
			{ change: { passRateChange: 0, meanChange: 0 } },
		]);
	});
});

describe(scoreDrops, () => {
	test('puts repeated large losses of a reliable Case before a larger drop', () => {
		expect.assertions(1);
		const cases = [
			summary('larger', [0.8, 0.8, 0.8], [0, 0, 0]),
			summary('repeated', [1, 1, 1, 1], [0.5, 0.5, 0.5, 1]),
		];
		const runs = [
			...runsOf('larger', [0.8, 0.8, 0.8], [0, 0, 0]),
			...runsOf('repeated', [1, 1, 1, 1], [0.5, 0.5, 0.5, 1]),
		];
		const drops = scoreDrops({ cases, runs });
		expect(drops.map(({ id, baseline }) => [id, baseline?.isRepeated])).toStrictEqual([
			['repeated', true],
			['larger', false],
		]);
	});

	test('pairs the scores of the Attempts that both Conditions ran', () => {
		expect.assertions(1);
		const [drop] = scoreDrops({
			cases: [summary('refund', [1, 0.75], [0.25])],
			runs: runsOf('refund', [1, 0.75], [0.25]),
		});
		expect(drop).toMatchObject({
			to: 0.25,
			baseline: {
				from: 0.875,
				change: -0.625,
				pairs: [{ attempt: 1, baseline: 1, plugin: 0.25 }],
			},
			reached: { baseline: { completed: 2, finished: 2 } },
		});
	});

	test('reads the pinned mean and ignores equal or missing scores', () => {
		expect.assertions(1);
		const cases = [
			summary('pinned', [], [0.5]),
			summary('missing', [1], []),
			summary('equal', [1, 0], [0.5]),
			summary('reused', [], [0.5]),
		];
		const pin = {
			cases: {
				pinned: { runs: 4, total: 3, fresh: FRESH },
				equal: { runs: 0, total: 0, fresh: FRESH },
				// The Invocation reused a part of the pinned Runs.
				reused: { runs: 4, total: 4, fresh: { baseline: 0, plugin: 0 } },
			},
		};
		expect(scoreDrops({ cases, runs: [], pin })).toMatchObject([
			{ id: 'pinned', to: 0.5, pin: { from: 0.75, change: -0.25 } },
		]);
	});
});

describe(pluginReadings, () => {
	test('keeps unexpected firings of the Pin separate from the current expectations', () => {
		expect.assertions(1);
		const pin = {
			cases: {
				a: {
					runs: 5,
					total: 3,
					fresh: FRESH,
					details: {
						...DETAILS,
						triggers: {
							// One of the five counted Runs was blocked.
							runs: 4,
							checked: ['skill' as const],
							expected: [],
							unexpected: [{ ...SKILL, fired: 3, firedMean: 1, skippedMean: 0 }],
						},
					},
				},
			},
		};
		expect(pluginReadings(summary('a', [], [0.5]), pin)).toMatchObject([
			{
				source: 'Current',
				errors: 0,
				runs: 1,
				triggers: [{ fired: 0, unexpected: false, skippedMean: 0.5 }],
			},
			{
				source: 'Pin',
				errors: 0,
				runs: 4,
				triggers: [{ fired: 3, unexpected: true, skippedMean: 0 }],
			},
		]);
	});
});

function summary(id: string, baseline: number[], plugin: number[]) {
	const runs: ScoredRun[] = [];
	for (const condition of ['baseline', 'plugin'] as const) {
		for (const score of condition === 'baseline' ? baseline : plugin) {
			runs.push({
				case: id,
				condition,
				status: 'completed',
				score,
				graders: [],
				messages: [{ triggers: [] }],
			});
		}
	}

	const [entry] = compareCases(new Map([[id, runs]]), [
		{ id, role: 'target', triggers: { checked: ['skill'], expected: [SKILL] } },
	]);
	if (typeof entry === 'undefined') throw new TypeError('Missing Case.');
	return {
		...entry.summary,
		enforcement: {
			cleared: [],
			blocked: [],
			passed: [],
			failed: [],
			unresolved: [],
			comparisons: [],
		},
	};
}

interface PairedRun extends Pick<InterruptedRun, 'case' | 'condition' | 'attempt'> {
	readonly status: 'completed';
	readonly score: number;
}

function runsOf(id: string, baseline: readonly number[], plugin: readonly number[]) {
	const runs: PairedRun[] = [];
	for (const [condition, scores] of [
		['baseline', baseline],
		['plugin', plugin],
	] as const) {
		for (const [index, score] of scores.entries()) {
			runs.push({ case: id, condition, attempt: index + 1, status: 'completed', score });
		}
	}
	return runs;
}
