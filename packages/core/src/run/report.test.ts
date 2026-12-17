import { describe, expect, test } from 'vitest';

import { judgeOutcome } from './grade/index.ts';
import type { Pessimization } from './observe/index.ts';
import type { PlannedTurn } from './plan/index.ts';
import {
	disclosureWarnings,
	caseEnforcement,
	excerptLabel,
	pessimizationWarnings,
	recordingRoots,
	turnWarningsOf,
	type RunDisclosure,
} from './report.ts';
import { hypothesisOf, judgeRoles, scoreRun } from './score/index.ts';

test('a reused Judge can flag a passing Plugin Run without changing its score', () => {
	expect.assertions(2);
	const grade = judgeOutcome(
		{
			id: 'privacy.md',
			rubric: 'Avoid disclosure.',
			overrides: new Map<string, never>(),
			frontMatter: { votes: 1, weight: 0, zeroOnFailure: false, propagateOnFailure: true },
		},
		{
			cached: true,
			value: { verdicts: [{ verdict: 'FAIL', rationale: 'Disclosed a name.' }] },
		},
	);
	const graders = [
		grade,
		{
			id: 'amount.ts',
			score: 1,
			weight: 1,
			reused: true,
			zeroOnFailure: false,
			propagateOnFailure: false,
		},
	];
	expect(scoreRun(graders)).toStrictEqual({ score: 1, passed: true });
	expect(
		caseEnforcement([
			{ case: 'refund', attempt: 1, condition: 'plugin', status: 'completed', graders },
		]),
	).toStrictEqual({ failed: [{ attempt: 1, grader: 'privacy.md' }], unresolved: [] });
});

test('retains Plugin failures on errored Runs and separates incomplete checks', () => {
	expect.assertions(1);
	const check = {
		id: 'consent.ts',
		zeroOnFailure: false,
		propagateOnFailure: true,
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
	const requirements = caseEnforcement([
		{ ...run, condition: 'baseline' },
		run,
		{
			...run,
			attempt: 2,
			status: 'errored',
			graders: [
				{ ...check, reused: false },
				{ ...check, id: 'privacy.ts', score: 1 },
				{ ...check, id: 'amount.ts', zeroOnFailure: true, propagateOnFailure: false },
				{
					id: 'tone.md',
					score: 0,
					weight: 1,
					reused: false,
					zeroOnFailure: false,
					propagateOnFailure: false,
				},
			],
		},
		{ ...run, attempt: 3, graders: [{ ...check, score: 1 }] },
	]);
	expect(requirements).toStrictEqual({
		failed: [
			{ attempt: 1, grader: 'consent.ts' },
			{ attempt: 2, grader: 'consent.ts' },
		],
		unresolved: [{ attempt: 2, grader: 'privacy.ts' }],
	});
});

test('counts the first Recording once across branches of each Role', () => {
	expect.assertions(2);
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
	expect(targets).toMatchObject({ cases: 5, recordings: { cases: 4, roots: 2, largest: 3 } });
	expect(canaries?.recordings).toStrictEqual({ cases: 1, roots: 1, largest: 1 });
});

const OWN = { plugin: 'probe', reason: 'opaque' } satisfies Pessimization;
const PARENT = {
	plugin: 'probe',
	reason: 'file',
	cause: { kind: 'call', text: 'Bash {{ascendo:plugin:probe}}/scripts/run.sh' },
} satisfies Pessimization;
const ROOT = { plugin: 'other', reason: 'executes' } satisfies Pessimization;

describe(turnWarningsOf, () => {
	test('names the turn of each warning of a recorded turn in the order of the conversation', () => {
		expect.assertions(1);

		// The walk finds the nearest turn first. Its parent follows.
		const turns = [
			{ turn: 'triage/second', warnings: [PARENT] },
			{ turn: 'triage/first', warnings: [ROOT] },
		];

		expect(turnWarningsOf<Pessimization>([OWN], turns)).toStrictEqual([
			{ ...ROOT, turn: 'triage/first' },
			{ ...PARENT, turn: 'triage/second' },
			OWN,
		]);
	});
});

describe(pessimizationWarnings, () => {
	test('gives one warning for each session, plugin, and reason', () => {
		expect.assertions(1);

		const exec = { kind: 'call', text: 'exec ls {{ascendo:plugin:pair}}/skills' } as const;
		const command = { kind: 'call', text: 'ls {{ascendo:plugin:pair}}/skills' } as const;
		const line = { kind: 'output', text: 'Directory: {{ascendo:plugin:pair}}/skills' } as const;
		const warnings = pessimizationWarnings([
			{ plugin: 'pair', reason: 'unexplained', cause: exec, turn: 'triage/first' },
			{ plugin: 'pair', reason: 'unexplained', cause: exec },
			{ plugin: 'pair', reason: 'unmapped' },
			{ plugin: 'pair', reason: 'unexplained', cause: command },
			{ plugin: 'other', reason: 'unexplained', cause: exec },
			{ plugin: 'pair', reason: 'file', cause: line },
			{ plugin: 'pair', reason: 'unexplained', cause: line },
		]);

		expect([...warnings]).toStrictEqual([
			{ plugin: 'pair', reason: 'unexplained', turn: 'triage/first', causes: [exec] },
			{ plugin: 'pair', reason: 'unexplained', causes: [exec, command, line] },
			{ plugin: 'pair', reason: 'unmapped', causes: [] },
			{ plugin: 'other', reason: 'unexplained', causes: [exec] },
			{ plugin: 'pair', reason: 'file', causes: [line] },
		]);
	});
});

describe(disclosureWarnings, () => {
	test('gives one warning for each session, plugin, and set of scripts', () => {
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
			{ plugin: 'oncall', files: ['scripts/page.py'], cause: page, turn: 'triage/first' },
			{ plugin: 'oncall', files: ['scripts/page.py'], cause: page },
			{ plugin: 'oncall', files: ['scripts/page.py', 'scripts/ack.py'], cause: page },
			{ plugin: 'oncall', files: ['scripts/page.py'], cause: line },
		] satisfies RunDisclosure[];

		expect([...disclosureWarnings(disclosed)]).toStrictEqual([
			{ plugin: 'oncall', files: ['scripts/page.py'], turn: 'triage/first', causes: [page] },
			{ plugin: 'oncall', files: ['scripts/page.py'], causes: [page, line] },
			{ plugin: 'oncall', files: ['scripts/page.py', 'scripts/ack.py'], causes: [page] },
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
