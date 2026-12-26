import {
	commandOutcome,
	type AnsweredMessage,
	type FinishedRun,
	type Trigger,
	CONDITIONS,
	disclosureWarnings,
	excerptLabel,
	pessimizationWarnings,
	ReportSchema,
	type Role,
	type Disclosure,
	type WaveStop,
} from '@ascendo/reporter';
import { assert, describe, expect, test } from 'vitest';

import { caseGrades, type GradeResult } from '#run/grade/index.ts';
import { pinSourceOf } from '#run/pin/manage/source.ts';
import { scoreRun } from '#run/score/index.ts';

import { caseEnforcement, type EnforcedRun, type Limit } from './comparisons.ts';
import { type ReportInput, buildReport } from './index.ts';

const SKILL = { plugin: 'probe', kind: 'skill', name: 'review' } as const;

test('a stop before Cases leaves every Role without a Verdict', () => {
	expect.assertions(4);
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
			stopped: { reason: 'error', message: 'The Suite is invalid.' },
		}),
	);
	expect(report.roles).toStrictEqual([]);
	expect(report.verdicts).toStrictEqual([]);
	expect(report.runs).toStrictEqual([]);
	const { reason } = commandOutcome([{ harness: 'fixture', report }]);
	expect(reason).toBe('stopped');
});

test('blocked Runs count as failures and an errored Run counts as nothing', () => {
	expect.assertions(5);
	const input = fixture();
	const { cases, verdicts, inputs } = ReportSchema.parse(
		buildReport({
			...input,
			mode: 'full',
			runs: input.runs.map(endedRun),
		}),
	);
	const [target] = cases;
	expect(target?.plugin.summary).toMatchObject({ runs: 2, finished: 3, passes: 1, total: 1 });
	expect(verdicts).toMatchObject([{ role: 'target', cases: 1, measured: { subjectMean: 0.5 } }]);
	// Only a Run that sent the message of its Case can fire the Triggers of the Case.
	expect(target?.triggers).toMatchObject({ runs: 1, expected: [{ fired: 1 }] });
	// A Pin compares the versions behind every Run that it counts.
	expect(inputs.versions.plugin.run).toStrictEqual(['1', '2']);
	expect(target?.enforcement.blocked).toStrictEqual([1]);
});

test('a report with blocked Runs can be pinned', () => {
	expect.assertions(1);
	const input = fixture();
	const runs = input.runs.map(endedRun).filter(({ status }) => status !== 'errored');
	const source = pinSourceOf(ReportSchema.parse(buildReport({ ...input, mode: 'full', runs })));
	assert(typeof source === 'object');
	// A Pin that refused them would hold only the luckiest reports.
	expect(source.cases[0]?.plugin).toMatchObject({ runs: 2, total: 1 });
});

test('a Case lists the Cases before it from the root Case on', () => {
	expect.assertions(1);
	const input = fixture();
	const {
		cases: [target],
	} = input;
	assert(typeof target !== 'undefined');

	const ask = { ...target, id: 'ask' };
	const confirm = { ...target, id: 'confirm', after: ask };
	const { cases } = buildReport({
		...input,
		cases: [ask, confirm, { ...target, after: confirm }],
	});
	expect(Object.fromEntries(cases.map(({ id, before }) => [id, before]))).toStrictEqual({
		ask: [],
		confirm: ['ask'],
		target: ['ask', 'confirm'],
	});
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

test('a Pin preserves unavailable outcomes and refuses errored Runs', () => {
	expect.assertions(2);
	const input = fixture();
	const runs = input.runs.map(gradedAttempt);
	const report = { ...input, mode: 'full' } as const;
	const source = pinSourceOf(ReportSchema.parse(buildReport({ ...report, runs })));
	assert(typeof source === 'object');
	const tally = { id: 'approval.ts', runs: 3, passes: 1, total: 1, unavailable: 1 };
	expect(source.cases[0]?.graders).toStrictEqual({ baseline: [tally], plugin: [tally] });

	const [first, ...others] = runs;
	assert(typeof first !== 'undefined');
	const crashed = [{ ...first, status: 'errored' } as const, ...others];
	expect(pinSourceOf(ReportSchema.parse(buildReport({ ...report, runs: crashed })))).toBe(
		'errored',
	);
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
				versions: { run: ['1'], judge: [] },
				stale: false,
				passed: score === 1,
				changes: [],
				observed: {},
				messages: [answerTo('target', triggers)],
			})),
		),
		conversations: [],
		waves: new Map<Role, WaveStop>(),
		maxRuns: 3,
		cost: { agent: tokens, judge: tokens },
		inputs: {
			run: settings,
			plugins: {},
			definitions: { target: { digest: 'digest', plugins: [], shared: [] } },
		},
		pinConflict,
	} satisfies ReportInput;
}

/** The first Plugin Run is blocked. The second one errors. */
function endedRun(run: FinishedRun) {
	if (run.condition === 'baseline') return run;
	switch (run.attempt) {
		case 1:
			return {
				...run,
				status: 'blocked',
				score: 0,
				passed: false,
				// The new Harness version answered only the earlier message.
				versions: { run: ['2'], judge: [] },
				messages: [answerTo('ask', [SKILL])],
			} as const;
		case 2:
			return {
				...run,
				status: 'errored',
				score: 0,
				passed: false,
			} as const;
		default:
			return {
				...run,
				score: 1,
				passed: true,
				messages: [answerTo('target', [SKILL])],
			} as const;
	}
}

function answerTo(evalCase: string, triggers: readonly Trigger[]) {
	return {
		case: evalCase,
		id: crypto.randomUUID(),
		checks: [],
		triggers,
		reused: false,
		session: { errors: [] },
		judgeSessions: [],
		pessimized: [],
		disclosed: [],
		directory: '.ascendo/+cache/fixture',
	} satisfies AnsweredMessage;
}

function gradedAttempt(run: FinishedRun) {
	const value = run.attempt === 1 ? null : run.attempt === 3;
	const score = Number(value);

	return {
		...run,
		score,
		status: 'completed',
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
		enforce(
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
		blocked: [],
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
		comparisons: [],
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

	const requirements = enforce(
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
		blocked: [],
		comparisons: [],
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

		const { unresolved, cleared } = enforce(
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

		const { unresolved } = enforce(limits, []);
		expect(unresolved).toStrictEqual([
			{ ...timeline, runs: 0, misses: [], incomplete: [], unavailable: [] },
		]);
	});

	test('counts earlier misses once when a later Wave expands the sample', () => {
		expect.assertions(5);

		const first = sample(0, 0.5, 1);
		const { failed: initial } = enforce(limits, first);
		expect(initial).toMatchObject([{ misses: [1, 2] }]);

		const { passed: four } = enforce(limits, sample(1, 0, 1, 1));
		expect(four).toHaveLength(1);

		const { passed: expanded } = enforce(limits, sample(0, 0.5, 1, 1, 1, 1));
		expect(expanded).toHaveLength(1);

		const { passed: reordered } = enforce(limits, sample(1, 1, 1, 1, 0, 0.5));
		expect(reordered).toHaveLength(1);

		const { failed: five } = enforce(limits, sample(1, 1, 1, 0, 0));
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

		const { unresolved: uncertain } = enforce(limits, [...sample(0, 1), gap]);
		expect(uncertain).toMatchObject([{ misses: [1], incomplete: [3] }]);

		const { failed: excess } = enforce(limits, [...sample(0, 0), gap]);
		expect(excess).toMatchObject([{ misses: [1, 2], incomplete: [3] }]);
	});

	test('passes at a guaranteed boundary and enforces resolution independently', () => {
		expect.assertions(3);
		const runs = sample(1, 1, null);
		const { passed, failed } = enforce(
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
		const { passed: equivalent } = enforce(
			[{ ...timeline, policy: 'minPassRate', limit: { passes: 2, per: 3 } }],
			runs,
		);
		expect(equivalent).toHaveLength(1);
	});

	test('compares safe integer ratios without losing precision in the products', () => {
		expect.assertions(1);

		const maxFailureRate = { failures: 6_004_799_503_160_657, per: 9_007_199_254_740_986 };
		const { failed: exact } = enforce(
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

/** The absolute requirements need no comparison. */
function enforce(limits: readonly Limit[], runs: readonly EnforcedRun[]) {
	return caseEnforcement(limits, runs, { id: 'refund', requirements: [] });
}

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
