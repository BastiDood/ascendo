import type { ExcerptId } from '@ascendo/core/harness';
import {
	commandOutcome,
	type FinishedRun,
	CONDITIONS,
	disclosureWarnings,
	excerptLabel,
	pessimizationWarnings,
	ReportSchema,
	type Role,
	type Disclosure,
	type ReportedRecording,
	type WaveStop,
} from '@ascendo/reporter';
import { assert, describe, expect, test } from 'vitest';

import { caseGrades, type GradeResult } from '#run/grade/index.ts';
import { pinnableOf, pinSourceOf } from '#run/pin/manage/source.ts';
import type { PlannedTurn } from '#run/plan/index.ts';
import { hypothesisOf, judgeRoles, scoreRun } from '#run/score/index.ts';

import { caseEnforcement } from './comparisons.ts';
import { type ReportInput, buildReport, recordingRoots } from './index.ts';

const SKILL = { plugin: 'probe', kind: 'skill', name: 'review' } as const;
const RECORDING = {
	id: 'recorded',
	turn: 'setup/ask',
	condition: 'plugin',
	triggers: [],
	checks: [],
	blocked: [],
	session: { errors: [] },
	pessimized: [],
	disclosed: [],
	directory: 'recorded',
} satisfies ReportedRecording;

describe('turn summaries', () => {
	const conversation = { id: 'setup' };
	const greet = {
		id: 'greet',
		conversation,
		triggers: {
			checked: ['skill' as const],
			expected: [{ ...SKILL, excerpts: new Map<string, ExcerptId>() }],
		},
	};
	const input = fixture();
	const [target] = input.cases;
	assert(typeof target !== 'undefined');

	const ask = {
		id: 'ask',
		conversation,
		triggers: { checked: ['skill' as const], expected: [] },
		parent: greet,
	};
	const cases = [
		{ ...target, continues: ask },
		{ ...target, id: 'other', continues: ask },
		{ ...target, id: 'third', continues: greet },
	];
	const { definitions } = input.inputs;
	const shared = {
		...input,
		cases,
		inputs: {
			...input.inputs,
			definitions: {
				...definitions,
				other: definitions.target,
				third: definitions.target,
			},
			turns: { 'setup/ask': 'ask', 'setup/greet': 'greet' },
		},
	} satisfies ReportInput;
	const first = { ...RECORDING, id: 'first', turn: 'setup/greet', triggers: [SKILL] };
	const second = { ...first, id: 'second', triggers: [] };
	const after = { ...RECORDING, continues: 'first', triggers: [SKILL] };

	test('counts each Recording once and keeps every Trigger with its own Turn', () => {
		expect.assertions(1);
		const baseline = { ...second, id: 'baseline', condition: 'baseline' as const };
		const { turns } = ReportSchema.parse(
			buildReport({ ...shared, recordings: [baseline, first, second, after] }),
		);
		expect(turns).toStrictEqual([
			{
				id: 'setup/ask',
				after: 'setup/greet',
				cases: ['target', 'other'],
				recordings: 1,
				triggers: {
					checked: ['skill'],
					expected: [],
					unexpected: [{ ...SKILL, fired: 1 }],
				},
			},
			{
				id: 'setup/greet',
				cases: ['target', 'other', 'third'],
				recordings: 2,
				triggers: {
					checked: ['skill'],
					expected: [{ ...SKILL, fired: 1 }],
					unexpected: [],
				},
			},
		]);
	});

	test('a missed Turn Trigger changes no score, Verdict, outcome, or Pin eligibility', () => {
		expect.assertions(4);
		const fired = buildReport({ ...shared, mode: 'full', recordings: [first] });
		const missed = buildReport({ ...shared, mode: 'full', recordings: [second] });
		expect(missed.cases).toStrictEqual(fired.cases);
		expect(missed.verdicts).toStrictEqual(fired.verdicts);
		const { reason: expected } = commandOutcome([{ harness: 'fixture', report: fired }]);
		const { reason } = commandOutcome([{ harness: 'fixture', report: missed }]);
		expect(reason).toBe(expected);
		expect(pinnableOf(pinSourceOf(missed))).toMatchObject({
			turns: [
				{ id: 'setup/ask', definition: 'ask', recordings: 0 },
				{ id: 'setup/greet', definition: 'greet', recordings: 1 },
			],
		});
	});
});

test('a stop before Cases leaves every Role without a Verdict', () => {
	expect.assertions(5);
	const input = fixture();
	const report = ReportSchema.parse(
		buildReport({
			...input,
			cases: [
				...input.cases,
				{
					id: 'other',
					role: 'canary',
					graders: [],
					judges: [],
					triggers: { checked: [], expected: [] },
				},
			],
			runs: [],
			stopped: { reason: 'error', message: 'Recording failed.' },
		}),
	);
	expect(report.incompleteRoles).toStrictEqual(['target', 'canary']);
	expect(report.roles).toStrictEqual([]);
	expect(report.verdicts).toStrictEqual([]);
	expect(report.runs).toStrictEqual([]);
	const { reason } = commandOutcome([{ harness: 'fixture', report }]);
	expect(reason).toBe('stopped');
});

test('a blocked Target leaves its Case evidence and the Canary Verdict intact', () => {
	expect.assertions(6);
	const input = fixture();
	const { inputs } = input;
	const { definitions } = inputs;
	const report = buildReport({
		...input,
		inputs: { ...inputs, definitions: { ...definitions, other: definitions.target } },
		cases: [
			...input.cases,
			{
				id: 'other',
				role: 'canary',
				graders: [],
				judges: [],
				triggers: { checked: [], expected: [] },
			},
		],
		runs: input.runs.filter(({ condition }) => condition === 'baseline'),
		recordings: [
			{
				...RECORDING,
				checks: [{ id: 'consent.ts', result: 'FAIL' }],
				blocked: ['target'],
			},
		],
	});
	const saved = ReportSchema.parse(report);
	expect(saved.incompleteRoles).toStrictEqual(['target']);
	expect(pinnableOf(pinSourceOf({ ...saved, mode: 'full' }))).toBe('incomplete');
	expect(saved.verdicts.map(({ role }) => role)).toStrictEqual(['canary']);
	expect(saved.cases[0]).toMatchObject({
		baseline: { summary: { runs: 3 } },
		plugin: { summary: { runs: 0 } },
	});
	expect(saved.roles.some(({ role }) => role === 'target')).toBe(false);
	const { reason } = commandOutcome([{ harness: 'fixture', report: saved }]);
	expect(reason).toBe('failed');
});

test('passing Turn assertions leave Case scores and Verdicts unchanged', () => {
	expect.assertions(3);
	const input = fixture();
	const { verdicts: expectedVerdicts, roles: expectedRoles } = buildReport(input);
	const { verdicts, roles, incompleteRoles } = buildReport({
		...input,
		recordings: [{ ...RECORDING, checks: [{ id: 'consent.ts', result: 'PASS' }] }],
	});
	expect(verdicts).toStrictEqual(expectedVerdicts);
	expect(roles).toStrictEqual(expectedRoles);
	expect(incompleteRoles).toBeUndefined();
});

test('a saved report preserves the Pin conflict that determines the command outcome', () => {
	expect.assertions(3);
	const input = fixture();
	const {
		pinConflict,
		settings: {
			run: { harness },
		},
	} = input;
	const report = buildReport(input);
	const saved = ReportSchema.parse(report);
	const { reason } = commandOutcome([{ harness, report: saved }]);
	expect(reason).toBe('conflict');
	expect(saved.cases[0]?.triggers.expected[0]?.skippedMean).toBe(1);
	expect(saved.pinConflict).toStrictEqual(pinConflict);
});

test('a Pin preserves unavailable outcomes and failures outside completed Runs', () => {
	expect.assertions(1);
	const input = fixture();
	const report = buildReport({
		...input,
		mode: 'full',
		runs: input.runs.map(gradedAttempt),
	});

	const source = pinSourceOf(ReportSchema.parse(report));
	expect(source?.cases[0]?.graders).toStrictEqual({
		baseline: [
			{ id: 'approval.ts', runs: 0, passes: 0, total: 0, errored: { runs: 3, failures: 1 } },
		],
		plugin: [
			{
				id: 'approval.ts',
				runs: 2,
				passes: 1,
				total: 1,
				unavailable: 1,
				errored: { runs: 1, failures: 1 },
			},
		],
	});
});

function fixture() {
	const harness = 'fixture';
	const versions = { run: '1', judge: '1' };
	const settings = { harness, runtime: 'fixture', settings: { model: 'fixture' } };
	const tokens = {
		inputTokens: 0,
		outputTokens: 0,
		cacheReadInputTokens: 0,
		cacheCreationInputTokens: 0,
	};
	const pinConflict = {
		harness,
		report: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
		file: '.ascendo/+pins/fixture/+current',
		cases: ['target'],
		plugins: ['probe'],
		shared: [],
	};
	return {
		id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
		suite: 'evals',
		globs: [],
		startedAt: '2026-01-01T00:00:00Z',
		mode: 'lite',
		settings: { run: settings, judge: settings, concurrency: 1, votes: 1 },
		versions,
		cases: [
			{
				id: 'target',
				role: 'target',
				graders: [],
				judges: [],
				triggers: { checked: ['skill'], expected: [SKILL] },
			},
		],
		runs: CONDITIONS.flatMap(condition =>
			[
				{ attempt: 1, score: 0.6, triggers: [SKILL] },
				{ attempt: 2, score: 0.6, triggers: [SKILL] },
				{ attempt: 3, score: 1, triggers: [] },
			].map(({ attempt, score, triggers }) => ({
				case: 'target',
				condition,
				attempt,
				status: 'completed',
				score,
				graders: [],
				triggers,
				reused: false,
				versions: { run: ['1'], judge: [] },
				stale: false,
				passed: score === 1,
				changes: [],
				session: { errors: [] },
				observed: { whole: [], excerpts: {} },
				pessimized: [],
				disclosed: [],
				judgeSessions: [],
				directory: `.ascendo/+cache/fixture/${condition}/${attempt}`,
			})),
		),
		chains: [],
		waves: new Map<Role, WaveStop>(),
		maxRuns: 3,
		cost: { agent: tokens, judge: tokens, recording: tokens },
		inputs: {
			run: settings,
			plugins: {},
			definitions: { target: { digest: 'digest', plugins: [], shared: [] } },
			turns: {},
		},
		pinConflict,
	} satisfies ReportInput;
}

function gradedAttempt(run: FinishedRun) {
	const value = run.attempt === 1 ? null : run.attempt === 3;
	const score = Number(value);

	return {
		...run,
		score,
		status: run.condition === 'baseline' || run.attempt === 2 ? 'errored' : 'completed',
		graders: [
			{
				id: 'approval.ts',
				kind: 'check',
				value,
				score,
				zeroOnFailure: false,
				weight: 1,
				reused: false,
			},
		],
	} satisfies FinishedRun;
}

test('a reused Judge can flag a passing Plugin Run without changing its score', () => {
	expect.assertions(3);

	const saved = {
		kind: 'judge',
		id: 'privacy.md',
		reused: true,
		score: 0,
		votes: [{ verdict: 'FAIL', rationale: 'Disclosed a name.' }],
	} satisfies GradeResult;
	const passed = {
		kind: 'check' as const,
		id: 'amount.ts',
		value: 1,
		score: 1,
		settings: { weight: 1, zeroOnFailure: false },
		reused: true,
	};
	const graders = caseGrades([
		{ ...saved, settings: { weight: 0, zeroOnFailure: false } },
		passed,
	]);
	const required = caseGrades([
		{ ...saved, settings: { weight: 1, zeroOnFailure: true } },
		passed,
	]);
	expect(scoreRun(required)).toMatchObject({ score: 0, passed: false });
	expect(scoreRun(graders)).toStrictEqual({ score: 1, passed: true });
	expect(
		caseEnforcement(
			[
				{
					grader: 'privacy.md',
					policy: 'maxFailureRate',
					limit: { failures: 0, per: 1 },
					source: '+config.ts',
				},
			],
			[{ case: 'refund', attempt: 1, condition: 'plugin', status: 'completed', graders }],
		),
	).toStrictEqual({
		cleared: [],
		passed: [],
		failed: [
			{
				source: '+config.ts',
				runs: 1,
				misses: [1],
				incomplete: [],
				unavailable: [],
				policy: 'maxFailureRate',
				limit: { failures: 0, per: 1 },
				grader: 'privacy.md',
			},
		],
		unresolved: [],
	});
});

test('retains Plugin failures on errored Runs and separates incomplete checks', () => {
	expect.assertions(1);

	const maxFailureRate = { failures: 0, per: 1 };
	const check = {
		kind: 'check',
		id: 'consent.ts',
		value: 0.5,
		zeroOnFailure: false,
		score: 0.5,
		weight: 0,
		reused: true,
	} as const;
	const run = {
		case: 'refund',
		condition: 'plugin',
		attempt: 1,
		status: 'completed',
		graders: [check],
	} as const;

	const requirements = caseEnforcement(
		['consent.ts', 'privacy.ts'].map(grader => ({
			grader,
			policy: 'maxFailureRate' as const,
			limit: maxFailureRate,
			source: '+config.ts',
		})),
		[
			{ ...run, condition: 'baseline' },
			run,
			{
				...run,
				attempt: 2,
				status: 'errored',
				graders: [
					{ ...check, reused: false },
					{ ...check, id: 'privacy.ts', value: true, score: 1 },
					{ ...check, id: 'amount.ts', zeroOnFailure: true },
					{
						kind: 'check',
						id: 'tone.md',
						value: 0,
						score: 0,
						weight: 1,
						reused: false,
						zeroOnFailure: false,
					},
				],
			},
			{ ...run, attempt: 3, graders: [{ ...check, value: true, score: 1 }] },
		],
	);

	expect(requirements).toStrictEqual({
		cleared: [],
		passed: [],
		failed: [
			{
				grader: 'consent.ts',
				source: '+config.ts',
				runs: 3,
				policy: 'maxFailureRate' as const,
				limit: maxFailureRate,
				misses: [1, 2],
				incomplete: [],
				unavailable: [],
			},
		],
		unresolved: [
			{
				grader: 'privacy.ts',
				source: '+config.ts',
				runs: 3,
				policy: 'maxFailureRate' as const,
				limit: maxFailureRate,
				misses: [],
				incomplete: [1, 2, 3],
				unavailable: [],
			},
		],
	});
});

describe('plugin failure allowances', () => {
	const limit = { failures: 1, per: 3 };
	const timeline = {
		grader: 'timeline.ts',
		source: '+config.ts',
		policy: 'maxFailureRate' as const,
		limit,
	};
	const limits = [timeline];

	test('retains limits and explicit clears when every Attempt was interrupted', () => {
		expect.assertions(2);

		const { unresolved, cleared } = caseEnforcement(
			[
				...limits,
				{ grader: 'reply.md', source: 'reply.md', policy: 'maxFailureRate', limit: null },
			],
			[{ case: 'refund', condition: 'plugin', attempt: 1, status: 'interrupted' }],
		);

		expect(unresolved).toStrictEqual([
			{ ...timeline, runs: 1, misses: [], incomplete: [1], unavailable: [] },
		]);
		expect(cleared).toStrictEqual([
			{ grader: 'reply.md', source: 'reply.md', policy: 'maxFailureRate' },
		]);
	});

	test('an assertion that blocks every Plugin Run leaves the limit unresolved', () => {
		expect.assertions(1);

		const { unresolved } = caseEnforcement(limits, []);
		expect(unresolved).toStrictEqual([
			{ ...timeline, runs: 0, misses: [], incomplete: [], unavailable: [] },
		]);
	});

	test('counts earlier misses once when a later Wave expands the sample', () => {
		expect.assertions(5);

		const first = sample(0, 0.5, 1);
		const { failed: initial } = caseEnforcement(limits, first);
		expect(initial).toMatchObject([{ misses: [1, 2] }]);

		const { passed: four } = caseEnforcement(limits, sample(1, 0, 1, 1));
		expect(four).toHaveLength(1);

		const { passed: expanded } = caseEnforcement(limits, sample(0, 0.5, 1, 1, 1, 1));
		expect(expanded).toHaveLength(1);

		const { passed: reordered } = caseEnforcement(limits, sample(1, 1, 1, 1, 0, 0.5));
		expect(reordered).toHaveLength(1);

		const { failed: five } = caseEnforcement(limits, sample(1, 1, 1, 0, 0));
		expect(five).toHaveLength(1);
	});

	test('retains known breaches and leaves a straddling interval unresolved', () => {
		expect.assertions(2);

		const gap = {
			case: 'refund',
			attempt: 3,
			condition: 'plugin',
			status: 'interrupted',
		} as const;

		const { unresolved: uncertain } = caseEnforcement(limits, [...sample(0, 1), gap]);
		expect(uncertain).toMatchObject([{ misses: [1], incomplete: [3] }]);

		const { failed: excess } = caseEnforcement(limits, [...sample(0, 0), gap]);
		expect(excess).toMatchObject([{ misses: [1, 2], incomplete: [3] }]);
	});

	test('passes at a guaranteed boundary and enforces resolution independently', () => {
		expect.assertions(3);
		const runs = sample(1, 1, null);
		const { passed, failed } = caseEnforcement(
			[
				timeline,
				{ ...timeline, policy: 'minResolutionRate', limit: { resolved: 1, per: 1 } },
			],
			runs,
		);
		expect(passed).toMatchObject([
			{ policy: 'maxFailureRate', misses: [], incomplete: [3], unavailable: [3] },
		]);
		expect(failed).toMatchObject([{ policy: 'minResolutionRate' }]);
		const { passed: equivalent } = caseEnforcement(
			[{ ...timeline, policy: 'minPassRate', limit: { passes: 2, per: 3 } }],
			runs,
		);
		expect(equivalent).toHaveLength(1);
	});

	test('compares safe integer ratios without losing precision in the products', () => {
		expect.assertions(1);

		const maxFailureRate = { failures: 6_004_799_503_160_657, per: 9_007_199_254_740_986 };
		const { failed: exact } = caseEnforcement(
			[
				{
					grader: 'timeline.ts',
					source: '+config.ts',
					policy: 'maxFailureRate',
					limit: maxFailureRate,
				},
			],
			sample(0, 0, 1),
		);
		expect(exact).toHaveLength(1);
	});
});

function sample(...scores: readonly (number | null)[]) {
	return scores.map((score, index) => ({
		case: 'refund',
		attempt: index + 1,
		condition: 'plugin' as const,
		status: 'completed' as const,
		graders: [
			{
				kind: 'check' as const,
				id: 'timeline.ts',
				value: score,
				score: score ?? 0,
				weight: 1,
				zeroOnFailure: false,
				reused: index < 3,
			},
		],
	}));
}

test('counts the first Recording once across branches of each Role', () => {
	expect.assertions(3);

	const root: PlannedTurn = {};
	const roots = recordingRoots([
		{ id: 'a', continues: root },
		{ id: 'b', continues: { parent: { parent: root } } },
		{ id: 'c', continues: { parent: root } },
		{ id: 'other', continues: {} },
		{ id: 'empty', continues: root },
		{ id: 'direct' },
		{ id: 'canary', continues: root },
	]);
	const tally = { total: 1, runs: 1 };
	const [targets, canaries] = judgeRoles(
		[
			...['a', 'b', 'c', 'other', 'direct'].map(id => ({
				id,
				role: 'target' as const,
				subject: tally,
				reference: tally,
			})),
			{ id: 'empty', role: 'target', subject: tally, reference: { total: 0, runs: 0 } },
			{ id: 'canary', role: 'canary', subject: tally, reference: tally },
		],
		hypothesisOf,
		roots,
	);

	assert(typeof targets !== 'undefined');
	assert(typeof canaries !== 'undefined');

	expect(targets).toMatchObject({ cases: 5, recordings: { cases: 4, roots: 2, largest: 3 } });
	expect(targets.interval).toStrictEqual({ lower: -1, upper: 1 });
	expect(canaries.recordings).toStrictEqual({ cases: 1, roots: 1, largest: 1 });
});

describe(pessimizationWarnings, () => {
	test('gives one warning for each plugin and reason', () => {
		expect.assertions(1);

		const exec = { kind: 'call', text: 'exec ls {{ascendo:plugin:pair}}/skills' } as const;
		const command = { kind: 'call', text: 'ls {{ascendo:plugin:pair}}/skills' } as const;
		const line = { kind: 'output', text: 'Directory: {{ascendo:plugin:pair}}/skills' } as const;
		const warnings = pessimizationWarnings([
			{ plugin: 'pair', reason: 'unexplained', cause: exec },
			{ plugin: 'pair', reason: 'unmapped' },
			{ plugin: 'pair', reason: 'unexplained', cause: command },
			{ plugin: 'other', reason: 'unexplained', cause: exec },
			{ plugin: 'pair', reason: 'file', cause: line },
			{ plugin: 'pair', reason: 'unexplained', cause: line },
		]);

		expect(warnings.toArray()).toStrictEqual([
			{ plugin: 'pair', reason: 'unexplained', causes: [exec, command, line] },
			{ plugin: 'pair', reason: 'unmapped', causes: [] },
			{ plugin: 'other', reason: 'unexplained', causes: [exec] },
			{ plugin: 'pair', reason: 'file', causes: [line] },
		]);
	});
});

describe(disclosureWarnings, () => {
	test('gives one warning for each plugin and set of scripts', () => {
		expect.assertions(1);

		const page = {
			kind: 'call',
			text: 'Bash uv run {{ascendo:plugin:oncall}}/scripts/page.py',
		} as const;
		const line = {
			kind: 'output',
			text: 'ran {{ascendo:plugin:oncall}}/scripts/page.py',
		} as const;
		const disclosed = [
			{ plugin: 'oncall', reason: 'script', files: ['scripts/page.py'], cause: page },
			{
				plugin: 'oncall',
				reason: 'script',
				files: ['scripts/page.py', 'scripts/ack.py'],
				cause: page,
			},
			{ plugin: 'oncall', reason: 'script', files: ['scripts/page.py'], cause: line },
			{ plugin: 'oncall', reason: 'hooks' },
		] satisfies Disclosure[];

		expect(disclosureWarnings(disclosed).toArray()).toStrictEqual([
			{ plugin: 'oncall', files: ['scripts/page.py'], causes: [page, line] },
			{ plugin: 'oncall', files: ['scripts/page.py', 'scripts/ack.py'], causes: [page] },
			{ plugin: 'oncall', files: [], causes: [] },
		]);
	});
});

describe(excerptLabel, () => {
	test.for([
		['probe:file:scripts/render.py', 'probe:scripts/render.py'],
		['probe:body:skills/triage/SKILL.md', 'probe:skills/triage/SKILL.md (body)'],
		['probe:*', 'probe:*'],
	] as const)('shows %s as %s', ([id, label]) => {
		expect.assertions(1);

		expect(excerptLabel(id)).toBe(label);
	});
});
