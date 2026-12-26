import { graderComparisons, passDrops, pluginReadings, type Declaration } from '@ascendo/reporter';
import { assert, describe, expect, test } from 'vitest';

import { compareCases, summarize, type ScoredRun } from './score/index.ts';

const SKILL = { plugin: 'p', kind: 'skill', name: 'triage' } as const;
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
		const refund = {
			baseline: [{ id, passes: 0, total: 0, runs: 32 }],
			plugin: [{ id, passes: 7, total: 7, runs: 32 }],
		};

		expect(
			graderComparisons({ ...entry, baseline, plugin }, { graders: { refund } }),
		).toMatchObject([{ effectChange: { passRateChange: -3 / 160 } }]);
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

		expect(graderComparisons(current, { graders: { refund: previous } })).toMatchObject([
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

describe(passDrops, () => {
	test('puts a lost majority first even when the larger drop still has a majority', () => {
		expect.assertions(1);
		const cases = [summary('smaller', [1, 0], [1, 0.9]), summary('larger', [1, 1], [1, 1, 0])];
		const pin = {
			cases: {
				smaller: { runs: 5, total: 4, details: DETAILS },
				larger: { runs: 3, total: 3 },
			},
		};

		expect(passDrops({ cases, pin })).toMatchObject([
			{
				id: 'smaller',
				reference: 'Pin',
				from: { passes: 3, runs: 5 },
				to: { passes: 1, runs: 2 },
				lostMajority: true,
			},
			{ id: 'larger', reference: 'Baseline', lostMajority: false },
		]);
	});

	test('ignores missing evidence on either side and equal pass rates at different depths', () => {
		expect.assertions(1);
		const cases = [
			summary('missing', [1], []),
			summary('empty', [], [0]),
			summary('equal', [1, 0], [1, 1, 0, 0]),
		];
		expect(passDrops({ cases })).toStrictEqual([]);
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

	const [entry] = compareCases(runs, [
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
