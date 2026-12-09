import { describe, expect, test } from 'vitest';

import type { AgentPlugin, Invoked } from '#adapter/harness.ts';
import type { ExpectedTrigger } from '#run/discover/index.ts';

import { namedTriggers, skillsOf, triggersOf } from './invoked.ts';

const TRIAGE = 'probe:skills/triage.v2/SKILL.md';
const REVIEWER = 'probe:agents/reviewer.md';

describe(triggersOf, () => {
	test('keeps each unit once, whatever name fired it', () => {
		expect.assertions(1);

		const invoked = [
			{ kind: 'skill', plugin: 'probe', name: 'triage-v2', unit: TRIAGE },
			{ kind: 'agent', plugin: 'probe', name: 'code-reviewer', unit: REVIEWER },
			{ kind: 'skill', name: 'compact' },
			{ kind: 'skill', plugin: 'probe', name: 'triage-issues', unit: TRIAGE },
		] satisfies Invoked[];

		expect(triggersOf(invoked)).toStrictEqual([REVIEWER, TRIAGE]);
	});
});

describe(namedTriggers, () => {
	const expected = [
		{ plugin: 'probe', kind: 'skill', name: 'triage-v2', units: new Map([['claude', TRIAGE]]) },
		{
			plugin: 'probe',
			kind: 'skill',
			name: 'triage-issues',
			units: new Map([['claude', TRIAGE]]),
		},
	] satisfies ExpectedTrigger[];
	const unit = { members: [], includes: [], executes: false };
	const plugins = new Map([
		[
			'probe',
			{
				scope: {
					units: [
						{
							...unit,
							anchor: 'skills/triage.v2/SKILL.md',
							kind: 'skill',
							names: ['triage-v2', 'triage-issues'],
						},
						{
							...unit,
							anchor: 'agents/reviewer.md',
							kind: 'agent',
							names: ['code-reviewer'],
						},
						{ ...unit, anchor: 'commands/hello.md', kind: 'skill', names: ['hello'] },
					],
					executes: false,
					roots: [],
				},
			},
		],
	]) satisfies ReadonlyMap<string, Pick<AgentPlugin, 'scope'>>;

	test('names a fired unit after every expected trigger of the harness that names it', () => {
		expect.assertions(1);

		expect(namedTriggers([TRIAGE], expected, 'claude', plugins)).toStrictEqual([
			{ plugin: 'probe', kind: 'skill', name: 'triage-issues' },
			{ plugin: 'probe', kind: 'skill', name: 'triage-v2' },
		]);
	});

	test('names any other fired unit by its kind and the first name that its scope gives it', () => {
		expect.assertions(1);

		expect(
			namedTriggers(
				[REVIEWER, TRIAGE, 'probe:commands/hello.md'],
				expected,
				'codex',
				plugins,
			),
		).toStrictEqual([
			{ plugin: 'probe', kind: 'agent', name: 'code-reviewer' },
			{ plugin: 'probe', kind: 'skill', name: 'hello' },
			{ plugin: 'probe', kind: 'skill', name: 'triage-v2' },
		]);
	});
});

describe(skillsOf, () => {
	test('lists every run of a skill and no agent', () => {
		expect.assertions(1);

		const invoked = [
			{ kind: 'skill', plugin: 'probe', name: 'hello' },
			{ kind: 'agent', plugin: 'probe', name: 'reviewer' },
			{ kind: 'skill', name: 'compact' },
			{ kind: 'skill', plugin: 'probe', name: 'hello' },
		] satisfies Invoked[];

		expect(skillsOf(invoked)).toStrictEqual([
			{ plugin: 'probe', name: 'hello' },
			{ name: 'compact' },
			{ plugin: 'probe', name: 'hello' },
		]);
	});
});
