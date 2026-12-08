import { describe, expect, test } from 'vitest';

import type { Pessimization } from './observe/index.ts';
import { pessimizationsOf } from './report.ts';

const OWN = { plugin: 'probe', reason: 'opaque' } satisfies Pessimization;
const PARENT = {
	plugin: 'probe',
	reason: 'file',
	call: 'Bash {{ascendo:plugin:probe}}/scripts/run.sh',
} satisfies Pessimization;
const ROOT = { plugin: 'other', reason: 'executes' } satisfies Pessimization;

describe(pessimizationsOf, () => {
	test('names the turn of each warning of a recorded turn, in the order of the conversation', () => {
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
