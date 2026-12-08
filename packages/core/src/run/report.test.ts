import { describe, expect, test } from 'vitest';

import type { Pessimization } from './observe/index.ts';
import { pessimizationsOf, pessimizationWarnings } from './report.ts';

const OWN = { plugin: 'probe', reason: 'opaque' } satisfies Pessimization;
const PARENT = {
	plugin: 'probe',
	reason: 'file',
	cause: { kind: 'call', text: 'Bash {{ascendo:plugin:probe}}/scripts/run.sh' },
} satisfies Pessimization;
const ROOT = { plugin: 'other', reason: 'executes' } satisfies Pessimization;

describe(pessimizationsOf, () => {
	test('names the turn of each warning of a recorded turn in the order of the conversation', () => {
		expect.assertions(1);

		// The walk finds the nearest turn first. Its parent follows.
		const turns = [
			{ turn: 'triage/second', pessimized: [PARENT] },
			{ turn: 'triage/first', pessimized: [ROOT] },
		];

		expect(pessimizationsOf([OWN], turns)).toStrictEqual([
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
