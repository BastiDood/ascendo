import type { Invoked, PluginScope } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import type { ExpectedTrigger } from '#run/discover/index.ts';
import { excerptIndexOf } from '#run/observe/index.ts';

import { namedTriggers, skillsOf, triggersOf } from './invoked.ts';

const TRIAGE = 'probe:body:skills/triage.v2/SKILL.md';
const REVIEWER = 'probe:body:agents/reviewer.md';

describe(triggersOf, () => {
	test('keeps each excerpt once, whatever name fired it', () => {
		expect.assertions(1);

		const invoked = [
			{ kind: 'skill', plugin: 'probe', name: 'triage-v2', excerpt: TRIAGE },
			{ kind: 'agent', plugin: 'probe', name: 'code-reviewer', excerpt: REVIEWER },
			{ kind: 'skill', name: 'compact' },
			{ kind: 'skill', plugin: 'probe', name: 'triage-issues', excerpt: TRIAGE },
		] satisfies Invoked[];

		expect(triggersOf(invoked)).toStrictEqual([REVIEWER, TRIAGE]);
	});
});

describe(namedTriggers, () => {
	const expected = [
		{
			plugin: 'probe',
			kind: 'skill',
			name: 'triage-v2',
			excerpts: new Map([['claude', TRIAGE]]),
		},
		{
			plugin: 'probe',
			kind: 'skill',
			name: 'triage-issues',
			excerpts: new Map([['claude', TRIAGE]]),
		},
	] satisfies ExpectedTrigger[];
	const activation = { includes: [], executes: false, surface: false };
	const scope = {
		excerpts: [
			{
				path: 'skills/triage.v2/SKILL.md',
				part: 'body',
				activation: { ...activation, kind: 'skill', names: ['triage-v2', 'triage-issues'] },
			},
			{
				path: 'agents/reviewer.md',
				part: 'body',
				activation: { ...activation, kind: 'agent', names: ['code-reviewer'] },
			},
			{
				path: 'commands/hello.md',
				part: 'body',
				activation: { ...activation, kind: 'skill', names: ['hello'] },
			},
		],
		executes: false,
		roots: [],
	} satisfies PluginScope;
	const plugins = new Map([
		[
			'probe',
			{ index: excerptIndexOf('probe', scope, new Map<string, ReadonlySet<string>>()) },
		],
	]);

	test('names a fired excerpt after every expected trigger of the harness that names it', () => {
		expect.assertions(1);

		expect(namedTriggers([TRIAGE], expected, 'claude', plugins)).toStrictEqual([
			{ plugin: 'probe', kind: 'skill', name: 'triage-issues' },
			{ plugin: 'probe', kind: 'skill', name: 'triage-v2' },
		]);
	});

	test('names any other fired excerpt by its kind and the first name that its scope gives it', () => {
		expect.assertions(1);

		expect(
			namedTriggers(
				[REVIEWER, TRIAGE, 'probe:body:commands/hello.md'],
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
