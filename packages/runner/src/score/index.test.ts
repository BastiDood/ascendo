import type { Trigger } from '@ascendo/core';
import type { ScoredRun } from '@ascendo/reporter';
import { assert, describe, expect, test } from 'vitest';

import {
	compareCases,
	compareRoles,
	scoreRun,
	summarize,
	summarizeSuite,
	type CaseInput,
} from './index.ts';

const GRADER_DEFAULTS = {
	kind: 'metric',
	rationale: '',
	zeroOnFailure: false,
	reused: false,
} as const;

describe('run scoring', () => {
	test('takes the weighted mean of the grader scores', () => {
		expect.assertions(1);

		const run = scoreRun([
			{ ...GRADER_DEFAULTS, id: 'cites-issue', weight: 1, value: 1 },
			{ ...GRADER_DEFAULTS, id: 'fetches-once', weight: 3, value: 0 },
		]);

		expect(run).toStrictEqual({ score: 0.25 });
	});

	test.for([
		{ zeroOnFailure: false, expected: 1 },
		{ zeroOnFailure: true, expected: 0 },
	])('scores a zero-weight failure under %o', ({ expected, ...policy }) => {
		expect.assertions(1);
		expect(
			scoreRun([
				{
					kind: 'metric',
					rationale: '',
					id: 'consent',
					weight: 0,
					...policy,
					value: 0.5,
					reused: true,
				},
				{ ...GRADER_DEFAULTS, id: 'amount', weight: 1, value: 1 },
			]),
		).toStrictEqual({ score: expected });
	});

	test('an Unavailable Grader can earn only its weight unless a confirmed failure zeroes the Run', () => {
		expect.assertions(2);
		const unknown = {
			...GRADER_DEFAULTS,
			id: 'amount',
			weight: 2,
			value: null,
		} as const;
		const known = { ...GRADER_DEFAULTS, id: 'refund', weight: 3, value: 0.5 };
		expect(scoreRun([unknown, known])).toStrictEqual({
			score: 0.3,
			scoreUpper: 0.7,
		});
		expect(scoreRun([unknown, { ...known, zeroOnFailure: true }])).toStrictEqual({
			score: 0,
		});
	});

	test('counts unavailable outcomes separately and applies zeroOnFailure even at zero weight', () => {
		expect.assertions(2);
		const graders = [
			{
				...GRADER_DEFAULTS,
				id: 'consent',
				weight: 0,
				value: null,
				zeroOnFailure: true,
			},
			{ ...GRADER_DEFAULTS, id: 'amount', weight: 1, value: 1 },
		] as const;
		expect(scoreRun(graders)).toStrictEqual({ score: 0, scoreUpper: 1 });
		const cases = summarized(
			[
				{ ...run('a', 'plugin', 0), graders },
				{ ...run('a', 'plugin', 0), graders, status: 'errored' },
			],
			[{ id: 'a', role: 'target', triggers: { checked: [], expected: [] } }],
		);
		expect(cases[0]?.plugin.graders[0]).toMatchObject({
			unavailable: 1,
			summary: { runs: 1, passes: 0, total: 0 },
		});
	});

	test('scores a run without graders as 0', () => {
		expect.assertions(1);

		expect(scoreRun([])).toStrictEqual({ score: 0 });
	});
});

describe('pass rates', () => {
	test('uses the exact observed pass rate for both measures at k = 1', () => {
		expect.assertions(1);

		const {
			passAtK: [passAtOne],
			passHatK: [passHatOne],
		} = summarize([1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

		expect([passAtOne, passHatOne]).toStrictEqual([5 / 16, 5 / 16]);
	});

	test('summarizes the scores of all runs of a case with pass@k and pass^k for each k', () => {
		expect.assertions(4);

		const { runs, passes, mean, passAtK, passHatK } = summarize([1, 0.5, 1]);
		expect([runs, passes]).toStrictEqual([3, 2]);
		expect(mean).toBeCloseTo(2.5 / 3);
		expect(passAtK.map(value => value.toFixed(4))).toStrictEqual([
			'0.6667',
			'1.0000',
			'1.0000',
		]);
		expect(passHatK.map(value => value.toFixed(4))).toStrictEqual([
			'0.6667',
			'0.3333',
			'0.0000',
		]);
	});
});

describe('suite summary', () => {
	test('weighs every case equally across the mean, pass@k, and pass^k', () => {
		expect.assertions(1);

		const suite = summarizeSuite([
			{ id: 'a', summary: summarize([1, 1]) },
			{ id: 'b', summary: summarize([0, 1]) },
		]);

		expect(suite).toStrictEqual({
			cases: 2,
			excluded: [],
			mean: 0.75,
			passAtK: [0.75, 1],
			passHatK: [0.75, 0.5],
		});
	});

	test('leaves out and names a case without a counted run', () => {
		expect.assertions(1);

		const suite = summarizeSuite([
			{ id: 'a', summary: summarize([1, 1]) },
			{ id: 'b', summary: summarize([]) },
		]);

		expect(suite).toStrictEqual({
			cases: 1,
			excluded: ['b'],
			mean: 1,
			passAtK: [1, 1],
			passHatK: [1, 1],
		});
	});
});

describe(compareRoles, () => {
	test('summarizes each role apart, targets before canaries, and skips a role without a case', () => {
		expect.assertions(2);

		const cases = [
			{ id: 'c', role: 'canary', triggers: { checked: [], expected: [] } },
			{ id: 't', role: 'target', triggers: { checked: [], expected: [] } },
		] satisfies CaseInput[];
		const runs = [
			run('t', 'plugin', 1),
			run('t', 'baseline', 0),
			run('c', 'plugin', 1),
			run('c', 'baseline', 1),
		];

		const roles = compareRoles(summarized(runs, cases));
		const targets = compareRoles(summarized(runs, cases.slice(1)));

		expect(
			roles.map(({ role, plugin, baseline }) => [role, plugin.mean, baseline.mean]),
		).toStrictEqual([
			['target', 1, 0],
			['canary', 1, 1],
		]);
		expect(targets.map(({ role }) => role)).toStrictEqual(['target']);
	});
});

describe('the Plugin Condition of a Case', () => {
	test('includes a Grader mean of zero and omits Graders with only errored Runs', () => {
		expect.assertions(2);
		const graders = [{ ...GRADER_DEFAULTS, id: 'amount.ts', weight: 1, value: 0 }];
		const [entry] = summarized(
			[
				{ ...run('a', 'baseline', 0), graders, status: 'errored' },
				{ ...run('a', 'plugin', 0), graders },
			],
			[{ id: 'a', role: 'target', triggers: { checked: [], expected: [] } }],
		);

		assert(typeof entry !== 'undefined');

		expect(entry.baseline.graders).toStrictEqual([]);
		expect(entry.plugin.graders).toMatchObject([
			{ id: 'amount.ts', summary: { runs: 1, mean: 0 } },
		]);
	});

	test('repeating an expected Trigger preserves each firing', () => {
		expect.assertions(1);
		const skill = { plugin: 'p', kind: 'skill', name: 'review' } as const;
		const [entry] = summarized(
			[run('a', 'plugin', 0.75, [skill])],
			[
				{
					id: 'a',
					role: 'target',
					triggers: { checked: ['skill'], expected: [skill, skill] },
				},
			],
		);
		const fired = { ...skill, fired: 1, firedMean: 0.75 };

		assert(typeof entry !== 'undefined');

		expect(entry.triggers).toStrictEqual({
			runs: 1,
			checked: ['skill'],
			expected: [fired, fired],
			unexpected: [],
		});
	});

	test('compares the scores with and without a trigger that missed a completed plugin run', () => {
		expect.assertions(1);

		const runs = [
			run('a', 'plugin', 1, [{ plugin: 'p', kind: 'skill', name: 'triage' }]),
			run('a', 'plugin', 1, [{ plugin: 'p', kind: 'skill', name: 'triage' }]),
			run('a', 'plugin', 0.25),
		] satisfies ScoredRun[];
		const [a] = summarized(runs, [
			{
				id: 'a',
				role: 'target',
				triggers: {
					checked: ['skill'],
					expected: [{ plugin: 'p', kind: 'skill', name: 'triage' }],
				},
			},
		]);

		assert(typeof a !== 'undefined');

		expect(a.triggers.expected).toStrictEqual([
			{
				plugin: 'p',
				kind: 'skill',
				name: 'triage',
				fired: 2,
				firedMean: 1,
				skippedMean: 0.25,
			},
		]);
	});

	test('counts the triggers of the completed runs only', () => {
		expect.assertions(1);

		const runs = [
			run('a', 'plugin', 1, [{ plugin: 'p', kind: 'skill', name: 'triage' }]),
			run('a', 'plugin', 1, [{ plugin: 'p', kind: 'skill', name: 'triage' }]),
			{
				...run('a', 'plugin', 0, [{ plugin: 'p', kind: 'skill', name: 'triage' }]),
				status: 'errored',
			},
		] satisfies ScoredRun[];
		const [a] = summarized(runs, [
			{
				id: 'a',
				role: 'target',
				triggers: {
					checked: ['skill'],
					expected: [{ plugin: 'p', kind: 'skill', name: 'triage' }],
				},
			},
		]);

		assert(typeof a !== 'undefined');

		expect(a.triggers.expected).toStrictEqual([
			{ plugin: 'p', kind: 'skill', name: 'triage', fired: 2, firedMean: 1 },
		]);
	});

	test('leaves a kind without a declaration unchecked and expects none of an empty one', () => {
		expect.assertions(1);

		const skill = { plugin: 'p', kind: 'skill', name: 'review' } as const;
		const agent = { plugin: 'p', kind: 'agent', name: 'review' } as const;
		const runs = [run('a', 'plugin', 1, [skill, agent])];
		const unexpected = ([[], ['skill'], ['skill', 'agent']] as const).map(checked => {
			const [a] = summarized(runs, [
				{ id: 'a', role: 'target', triggers: { checked, expected: [] } },
			]);
			return a?.triggers.unexpected.map(({ kind }) => kind);
		});

		expect(unexpected).toStrictEqual([[], ['skill'], ['agent', 'skill']]);
	});

	test('counts a skill and an agent of one name apart', () => {
		expect.assertions(1);

		const skill = { plugin: 'p', kind: 'skill', name: 'review' } as const;
		const agent = { plugin: 'p', kind: 'agent', name: 'review' } as const;
		const [a] = summarized(
			[run('a', 'plugin', 1, [agent])],
			[
				{
					id: 'a',
					role: 'target',
					triggers: { checked: ['skill', 'agent'], expected: [skill] },
				},
			],
		);

		assert(typeof a !== 'undefined');

		expect(a.triggers).toStrictEqual({
			runs: 1,
			checked: ['skill', 'agent'],
			expected: [{ ...skill, fired: 0, skippedMean: 1 }],
			unexpected: [{ ...agent, fired: 1, firedMean: 1 }],
		});
	});

	test('gives the Wilson interval of the pass rate, not of the fractional passes', () => {
		expect.assertions(2);

		const [a] = summarized(runsIn('a', 'plugin', 1, 0.5, 1), [
			{ id: 'a', role: 'target', triggers: { checked: [], expected: [] } },
		]);

		// 2 passes of 3, though the scores sum to 2.5.

		assert(typeof a?.plugin.summary.interval !== 'undefined');

		expect(a.plugin.summary.interval.lower).toBeCloseTo(0.2077, 4);
		expect(a.plugin.summary.interval.upper).toBeCloseTo(0.9385, 4);
	});
});

describe(compareCases, () => {
	test('adds the difference of the means', () => {
		expect.assertions(2);

		const runs = [...runsIn('a', 'plugin', 1, 1, 1), ...runsIn('a', 'baseline', 0, 0, 1)];
		const [a] = summarized(runs, [
			{ id: 'a', role: 'target', triggers: { checked: [], expected: [] } },
		]);
		assert(typeof a !== 'undefined');

		expect(a.difference).toBeCloseTo(2 / 3);
		expect(a.flags).toStrictEqual([]);
	});

	test.for([
		{ role: 'target', baseline: [1], plugin: [1, 1], flags: [{ kind: 'SATURATED' }] },
		{ role: 'target', baseline: [1, 0.9], plugin: [1, 1], flags: [] },
		{ role: 'target', baseline: [1, 1], plugin: [1, 0.9], flags: [] },
		{ role: 'target', baseline: [], plugin: [1], flags: [] },
		{ role: 'canary', baseline: [1], plugin: [1], flags: [] },
	] as const)(
		'flags $role with $baseline and $plugin as $flags',
		({ role, flags, ...scores }) => {
			expect.assertions(1);
			const [entry] = summarized(
				[
					...runsIn('a', 'baseline', ...scores.baseline),
					...runsIn('a', 'plugin', ...scores.plugin),
				],
				[{ id: 'a', role, triggers: { checked: [], expected: [] } }],
			);
			expect(entry?.flags).toStrictEqual(flags);
		},
	);

	test.for([
		['target', { runs: 2, mean: 0.5, blocked: 1 }],
		['canary', { runs: 1, mean: 1, blocked: 1 }],
	] as const)('a Blocked Run of a %s gives %o', ([role, expected]) => {
		expect.assertions(1);
		const runs = [
			run('a', 'plugin', 1),
			{ ...run('a', 'plugin', 0), status: 'blocked', score: 0 },
		] satisfies ScoredRun[];
		const [entry] = summarized(runs, [
			{ id: 'a', role, triggers: { checked: [], expected: [] } },
		]);
		expect(entry?.plugin.summary).toMatchObject(expected);
	});

	test('a Target with an unscored Attempt can still improve', () => {
		expect.assertions(1);
		const [entry] = compareCases(
			new Map([
				[
					'a',
					[
						run('a', 'baseline', 1),
						run('a', 'plugin', 1),
						{
							case: 'a',
							condition: 'plugin',
							attempt: 2,
							status: 'interrupted',
							reason: 'stopped',
						} as const,
					],
				],
			]),
			[{ id: 'a', role: 'target', triggers: { checked: [], expected: [] } }],
		);
		expect(entry?.summary.flags).toStrictEqual([]);
	});

	test('leaves the difference out without a counted run in each condition', () => {
		expect.assertions(3);

		const runs = [
			...runsIn('a', 'plugin', 1, 0),
			{ ...run('a', 'baseline', 0), status: 'errored' },
		] satisfies ScoredRun[];
		const [a] = summarized(runs, [
			{ id: 'a', role: 'canary', triggers: { checked: [], expected: [] } },
		]);
		assert(typeof a !== 'undefined');

		expect(a.baseline.summary).toMatchObject({ runs: 0, finished: 1 });
		expect(a.baseline.summary.interval).toBeUndefined();
		expect(a.difference).toBeUndefined();
	});
});

function summarized(runs: readonly ScoredRun[], cases: readonly CaseInput[]) {
	return compareCases(
		Map.groupBy(runs, ({ case: id }) => id),
		cases,
	).map(({ summary }) => summary);
}

function runsIn(id: string, which: ScoredRun['condition'], ...scores: readonly number[]) {
	return scores.map(score => run(id, which, score));
}

function run(
	id: string,
	which: ScoredRun['condition'],
	score: number,
	triggers: readonly Trigger[] = [],
) {
	return {
		case: id,
		condition: which,
		status: 'completed',
		score,
		graders: [],
		messages: [{ triggers }],
	} satisfies ScoredRun;
}

describe('summaries without a counted run', () => {
	test('leave the mean out of the case and of the suite', () => {
		expect.assertions(2);

		const empty = summarize([]);
		expect(empty).toStrictEqual({ runs: 0, passes: 0, total: 0, passAtK: [], passHatK: [] });
		expect(summarizeSuite([{ id: 'a', summary: empty }])).toStrictEqual({
			cases: 0,
			excluded: ['a'],
			passAtK: [],
			passHatK: [],
		});
	});
});
