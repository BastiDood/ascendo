import type { ExcerptId } from '@ascendo/core/harness';
import {
	commandOutcome,
	type AnsweredMessage,
	type FinishedRun,
	type GraderOutcome,
	type Trigger,
	CONDITIONS,
	disclosureWarnings,
	dependencyLabel,
	pessimizationWarnings,
	ReportSchema,
	type Disclosure,
} from '@ascendo/reporter';
import { assert, describe, expect, test } from 'vitest';
import { z } from 'zod';

import { PIN_VERSION, type Pin } from '#pin/file.ts';
import { pinSourceOf } from '#pin/source.ts';
import { scoreRun } from '#score/index.ts';

import { caseEnforcement, type EnforcedRun, type Limit } from './comparisons.ts';
import { type ReportInput, buildReport } from './index.ts';

const SKILL = { plugin: 'probe', kind: 'skill', name: 'review' } as const;

test('a stop before any Run ends leaves the Verdict open', () => {
	expect.assertions(3);
	const input = fixture();
	const report = ReportSchema.parse(
		buildReport({
			...input,
			runs: input.runs.map(({ case: id, condition, attempt }) => ({
				case: id,
				condition,
				attempt,
				status: 'interrupted' as const,
				reason: 'stopped' as const,
			})),
			stopped: { reason: 'interrupt' },
		}),
	);
	expect(report.verdicts).toMatchObject([
		{ verdict: 'INCONCLUSIVE', attempts: 0, interrupted: true },
	]);
	expect(report.verdicts[0]).not.toHaveProperty('insufficientCases');
	const { reason } = commandOutcome([{ harness: 'fixture', report }]);
	expect(reason).toBe('interrupt');
});

test('a saved report identifies the Vote that threw without storing the exception', () => {
	expect.assertions(1);
	const vote = { judge: 'refund', vote: 2, retry: 0, reason: 'exception', errors: [] } as const;
	const grader = {
		case: 'fruit',
		condition: 'plugin',
		grader: 'refund',
		kind: 'judge',
		reply: { kind: 'run', attempt: 1 },
		vote,
	} as const;
	const stopped = { reason: 'error', message: 'Judge failed.', graderErrors: [grader] } as const;
	const { stopped: saved } = ReportSchema.parse(buildReport({ ...fixture(), stopped }));
	expect(saved).toStrictEqual(stopped);
});

test('a saved report rejects inverted Run bounds and impossible totals', () => {
	expect.assertions(2);
	const report = buildReport(fixture());
	const [first] = report.runs;
	const [entry] = report.cases;
	assert(typeof first !== 'undefined');
	assert(typeof entry !== 'undefined');
	expect(() =>
		ReportSchema.parse({
			...report,
			runs: [{ ...first, status: 'completed', score: 1, scoreUpper: 0 }],
		}),
	).toThrow('upper score');
	const { plugin } = entry;
	const summary = { ...plugin.summary, totalUpper: plugin.summary.runs + 1 };
	expect(() =>
		ReportSchema.parse({ ...report, cases: [{ ...entry, plugin: { ...plugin, summary } }] }),
	).toThrow('score bounds');
});

test.for([
	{ status: 'blocked', score: 1 },
	{ status: 'blocked', score: 0, scoreUpper: 1 },
	{ status: 'errored', score: 0, scoreUpper: 1 },
])('a saved report rejects contradictory Run fields %o', fields => {
	expect.assertions(1);
	const report = buildReport(fixture());
	const [run] = report.runs;
	assert(run?.status === 'completed');
	expect(() => ReportSchema.parse({ ...report, runs: [{ ...run, ...fields }] })).toThrow(
		z.ZodError,
	);
});

test('a `full` Verdict includes every Attempt through its minimum even after a decisive first Attempt', () => {
	expect.assertions(2);
	const input = fixture();
	const [target] = input.cases;
	assert(typeof target !== 'undefined');
	const cases = Array.from({ length: 9 }, (_, index) => ({ ...target, id: String(index) }));
	const runs = cases
		.values()
		.flatMap(({ id }) => gainsOf(id, input.runs))
		.toArray();
	const full = { ...input, mode: 'full', cases, runs } as const;
	const { verdicts } = buildReport(full);
	expect(verdicts).toMatchObject([
		{ verdict: 'IMPROVED', attempts: 3, measured: { subjectMean: 1 / 3, referenceMean: 0 } },
	]);

	const partial = { ...full, runs: runs.filter(({ attempt }) => attempt <= 2) };
	const { verdicts: stopped } = buildReport({ ...partial, stopped: { reason: 'interrupt' } });
	expect(stopped).toMatchObject([{ verdict: 'INCONCLUSIVE', attempts: 2 }]);
});

test('a Blocked Run of a Target counts as a failure and an errored one as nothing', () => {
	expect.assertions(4);
	const input = fixture();
	const { cases, inputs } = ReportSchema.parse(
		buildReport({
			...input,
			mode: 'full',
			runs: input.runs.map(endedRun),
		}),
	);
	const [target] = cases;
	assert(typeof target !== 'undefined');
	expect(target.plugin.summary).toMatchObject({ runs: 2, finished: 3, passes: 1, total: 1 });
	// Only a Run that sent the message of its Case can fire the Triggers of the Case.
	expect(target.triggers).toMatchObject({ runs: 1, expected: [{ fired: 1 }] });
	// A Pin compares the versions behind every Run without an error.
	expect(inputs.versions.plugin.run).toStrictEqual(['1', '2']);
	expect(target.enforcement.blocked).toStrictEqual([1]);
});

test('an errored Run fails the command and leaves the report without any Verdict', () => {
	expect.assertions(4);
	const plain = fixture();
	const definition = plain.inputs.definitions.target.digest;
	const tally = { runs: 3, total: 3 };
	const entry = { id: 'target', definition, baseline: tally, plugin: tally, sessions: [] };
	const pinned = {
		version: PIN_VERSION,
		report: 'pinned',
		startedAt: '2026-11-20T00:00:00Z',
		versions: { baseline: { run: [], judge: [] }, plugin: { run: [], judge: [] } },
		plugins: {},
		run: plain.inputs.run,
		cases: [{ ...entry, observed: { baseline: {}, plugin: {} } }],
	} satisfies Pin;
	const input = { ...plain, pinned };
	const { verdicts, pin } = buildReport(input);
	expect([verdicts.length, pin?.plugin.length]).toStrictEqual([1, 1]);

	const report = buildReport({ ...input, runs: input.runs.map(endedRun) });
	expect(report.verdicts).toStrictEqual([]);
	expect(report.pin?.plugin).toStrictEqual([]);
	const { reason } = commandOutcome([{ harness: 'fixture', report }]);
	expect(reason).toBe('errored');
});

test('an Unavailable prerequisite leaves its dependent Case unscored and prevents promotion', () => {
	expect.assertions(5);
	const input = fixture();
	const prerequisite = {
		case: 'ask',
		id: 'first',
		index: 0,
		checks: [
			{
				kind: 'judge',
				id: 'confirm.md',
				zeroOnFailure: false,
				weight: 1,
				reused: false,
				votes: [{ value: null, rationale: 'Incomplete records.' }],
			},
		],
	} as const;
	const report = ReportSchema.parse(
		buildReport({
			...input,
			mode: 'full',
			runs: input.runs.map(({ case: id, condition, attempt }) => ({
				case: id,
				condition,
				attempt,
				status: 'interrupted',
				reason: 'prerequisite',
				prerequisite,
			})),
		}),
	);
	const voteError = { judge: 'confirm.md', vote: 1, retry: 0, reason: 'missing_output' };
	expect(() =>
		ReportSchema.parse({ ...report, runs: [{ ...report.runs[0], voteError }] }),
	).toThrow(z.ZodError);
	expect(report.cases[0]?.plugin.summary).toMatchObject({ runs: 0, blocked: 0 });
	expect(report.verdicts).toMatchObject([
		{
			verdict: 'INCONCLUSIVE',
			attempts: 3,
		},
	]);
	const { reason } = commandOutcome([{ harness: 'fixture', report }]);
	expect(reason).toBe('unresolved');
	expect(pinSourceOf(report)).toBe('incomplete');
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

test('a report leaves out a Trigger that only another Harness can fire', () => {
	expect.assertions(1);
	const input = fixture();
	const [target] = input.cases;
	assert(typeof target !== 'undefined');

	const reviewer = {
		plugin: 'probe',
		kind: 'agent',
		name: 'reviewer',
		excerpts: new Map([['other', new Set<ExcerptId>(['probe:body:agents/reviewer.md'])]]),
	} as const;
	const { checked, expected } = target.triggers;
	const triggers = { checked, expected: [...expected, reviewer] };
	const { cases } = buildReport({ ...input, cases: [{ ...target, triggers }] });
	expect(cases[0]?.triggers.expected.map(({ name }) => name)).toStrictEqual([SKILL.name]);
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

test('an exhausted Vote supplies no score and prevents a successful command or Pin', () => {
	expect.assertions(4);
	const input = fixture();
	const [first, ...others] = input.runs.map(gradedAttempt);
	assert(typeof first !== 'undefined');
	const { case: id, condition, attempt } = first;
	const voteError = { judge: 'answer.md', vote: 1, retry: 2, reason: 'invalid_verdict' } as const;
	const runs = [
		{
			case: id,
			condition,
			attempt,
			status: 'interrupted',
			reason: 'vote-error',
			voteError,
		} as const,
		...others,
	];
	const report = ReportSchema.parse(buildReport({ ...input, mode: 'full', runs }));
	expect(report.verdicts).toStrictEqual([]);
	expect(report.runs.find(run => run.status === 'interrupted')).not.toHaveProperty('score');
	expect(commandOutcome([{ harness: 'fixture', report }])).toMatchObject({
		reason: 'errored',
		details: [{ errored: { voteError } }],
	});
	expect(pinSourceOf(report)).toBe('errored');
});

test('a Pin preserves Unavailable Judge outcomes and refuses errored Runs', () => {
	expect.assertions(3);
	const input = fixture();
	const runs = input.runs.map(gradedAttempt);
	const report = { ...input, mode: 'full' } as const;
	const source = pinSourceOf(ReportSchema.parse(buildReport({ ...report, runs })));
	assert(typeof source === 'object');
	const tally = { id: 'approval.md', runs: 3, passes: 1, total: 1, unavailable: 1 };
	const { unresolved } = enforce(
		[
			{
				grader: tally.id,
				policy: 'minPassRate',
				source: 'Suite',
				limit: { passes: 2, per: 3 },
			},
		],
		runs,
	);
	expect(unresolved).toMatchObject([{ misses: [2], unavailable: [1] }]);
	expect(source.cases[0]).toMatchObject({
		plugin: { total: 1, totalUpper: 2 },
		graders: { baseline: [tally], plugin: [tally] },
	});

	const crashed = input.runs.map(endedRun);
	expect(pinSourceOf(ReportSchema.parse(buildReport({ ...report, runs: crashed })))).toBe(
		'errored',
	);
});

type SampleRun = ReturnType<typeof fixture>['runs'][number];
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
		settings: { run: settings, judge: settings, concurrency: 1, votes: 1, maxRuns: 5 },
		versions,
		cases: [
			{
				id: 'target',
				role: 'target',
				graders: [],
				judges: [],
				triggers: {
					checked: ['skill'],
					expected: [
						{
							...SKILL,
							excerpts: new Map([
								[
									harness,
									new Set<ExcerptId>(['probe:body:skills/review/SKILL.md']),
								],
							]),
						},
					],
				},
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
				changes: [],
				observed: {},
				messages: [answerTo('target', triggers)],
			})),
		),
		conversations: [],
		cost: { agent: tokens, judge: tokens },
		inputs: {
			run: settings,
			plugins: {},
			definitions: { target: { digest: 'digest', plugins: [], shared: [] } },
		},
		pinConflict,
	} satisfies ReportInput;
}

function* gainsOf(id: string, runs: readonly SampleRun[]) {
	for (const run of runs) {
		const passed = run.condition === 'plugin' && run.attempt === 1;
		yield { ...run, case: id, score: Number(passed) };
	}
}

/** The first Plugin Run is blocked. The second one errors. */
function endedRun(run: SampleRun) {
	if (run.condition === 'baseline') return run;
	switch (run.attempt) {
		case 1:
			return {
				...run,
				status: 'blocked',
				score: 0,
				// The new Harness version answered only the earlier message.
				versions: { run: ['2'], judge: [] },
				messages: [answerTo('ask', [SKILL])],
			} as const;
		case 2:
			return {
				...run,
				status: 'errored',
				score: 0,
			} as const;
		default:
			return {
				...run,
				score: 1,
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

function gradedAttempt(run: SampleRun) {
	const value = run.attempt === 1 ? null : run.attempt === 3;
	const score = Number(value);
	const result: FinishedRun = {
		...run,
		score,
		status: 'completed',
		graders: [
			{
				id: 'approval.md',
				kind: 'judge',
				votes: [{ value, rationale: 'Approval record.' }],
				zeroOnFailure: false,
				weight: 1,
				reused: false,
			},
		],
	};
	return value === null ? { ...result, scoreUpper: 1 } : result;
}

test('a reused Judge can flag a passing Plugin Run without changing its score', () => {
	expect.assertions(3);

	const saved = {
		kind: 'judge',
		id: 'privacy.md',
		reused: true,
		votes: [{ value: false, rationale: 'Disclosed a name.' }],
		weight: 1,
		zeroOnFailure: false,
	} satisfies GraderOutcome;
	const passed = {
		kind: 'metric' as const,
		rationale: '',
		id: 'amount.ts',
		value: 1,
		weight: 1,
		zeroOnFailure: false,
		reused: true,
	};
	const graders = [{ ...saved, weight: 0 }, passed];
	const required = [{ ...saved, zeroOnFailure: true }, passed];
	expect(scoreRun(required)).toMatchObject({ score: 0 });
	expect(scoreRun(graders)).toStrictEqual({ score: 1 });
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
				interrupted: 0,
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
		kind: 'metric',
		rationale: '',
		id: 'consent.ts',
		value: 0.5,
		zeroOnFailure: false,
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
					{ ...check, id: 'privacy.ts', value: 1 },
					{ ...check, id: 'amount.ts', zeroOnFailure: true },
					{
						kind: 'metric',
						rationale: '',
						id: 'tone.md',
						value: 0,
						weight: 1,
						reused: false,
						zeroOnFailure: false,
					},
				],
			},
			{ ...run, attempt: 3, graders: [{ ...check, value: 1 }] },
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
				interrupted: 0,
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
				interrupted: 0,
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
			[
				{
					case: 'refund',
					condition: 'plugin',
					attempt: 1,
					status: 'interrupted',
					reason: 'stopped',
				},
			],
		);

		expect(unresolved).toStrictEqual([
			{ ...timeline, runs: 0, interrupted: 1, misses: [], incomplete: [], unavailable: [] },
		]);
		expect(cleared).toStrictEqual([
			{ grader: 'reply.md', source: 'reply.md', policy: 'maxFailureRate' },
		]);
	});

	test('an assertion that blocks every Plugin Run leaves the limit unresolved', () => {
		expect.assertions(1);

		const { unresolved } = enforce(limits, []);
		expect(unresolved).toStrictEqual([
			{ ...timeline, runs: 0, interrupted: 0, misses: [], incomplete: [], unavailable: [] },
		]);
	});

	test('counts earlier misses once when later Attempts expand the sample', () => {
		expect.assertions(5);

		const { failed: initial } = enforce(limits, sample(0, 0.5, 1));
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

	test('the ratio holds for whatever number of Attempts ran', () => {
		expect.assertions(2);
		const { passed } = enforce(limits, sample(1));
		expect(passed).toHaveLength(1);
		const { failed } = enforce(limits, sample(0));
		expect(failed).toHaveLength(1);
	});

	test('retains known breaches and leaves a straddling interval unresolved', () => {
		expect.assertions(2);

		const gap = { ...GAP, attempt: 3 };
		const { unresolved: uncertain } = enforce(limits, [...sample(0, 1), gap]);
		expect(uncertain).toMatchObject([{ misses: [1], incomplete: [], interrupted: 1 }]);

		const { failed: excess } = enforce(limits, [...sample(0, 0), gap]);
		expect(excess).toMatchObject([{ misses: [1, 2], incomplete: [], interrupted: 1 }]);
	});

	test.for([
		{ policy: 'minPassRate', limit: { passes: 1, per: 1 } },
		{ policy: 'maxFailureRate', limit: { failures: 0, per: 1 } },
		{ policy: 'minResolutionRate', limit: { resolved: 1, per: 1 } },
	] as const)('an interrupted Attempt could still end either way: %o', requirement => {
		expect.assertions(1);
		const gap = { ...GAP, attempt: 2 };
		const { unresolved } = enforce([{ ...timeline, ...requirement }], [...sample(1), gap]);
		expect(unresolved).toHaveLength(1);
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
});

const GAP = {
	case: 'refund',
	condition: 'plugin',
	status: 'interrupted',
	reason: 'stopped',
} as const;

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
				kind: 'metric' as const,
				rationale: '',
				id: 'timeline.ts',
				value: score,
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

describe(dependencyLabel, () => {
	test.for([
		['probe:body:skills/triage/SKILL.md', 'probe:skills/triage/SKILL.md'],
		['probe:file:shared/tone.md', 'probe:shared/tone.md'],
		['probe:*', 'probe:*'],
		['+servers/docs/search/+handler.ts', '+servers/docs/search/+handler.ts'],
	] as const)('shows %s as %s', ([id, label]) => {
		expect.assertions(1);

		expect(dependencyLabel(id)).toBe(label);
	});
});
