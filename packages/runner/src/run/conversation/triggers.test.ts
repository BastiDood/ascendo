import type { Invoked } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import type { ResolvedScope } from '#plugins/index.ts';
import type { ExpectedTrigger } from '#suite/discover/index.ts';

import { excerptIndexOf } from './send/capture/observe/index.ts';
import { namedTriggers, triggersOf } from './triggers.ts';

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
		code: null,
	} satisfies Pick<ResolvedScope, 'excerpts' | 'code'>;
	const plugins = new Map([
		[
			'probe',
			{
				index: excerptIndexOf('probe', scope),
			},
		],
	]);

	test('names a fired excerpt after every expected trigger of the harness that names it', () => {
		expect.assertions(1);

		expect(namedTriggers('claude', plugins, [TRIAGE], expected)).toStrictEqual([
			{ plugin: 'probe', kind: 'skill', name: 'triage-issues' },
			{ plugin: 'probe', kind: 'skill', name: 'triage-v2' },
		]);
	});

	test('names any other fired excerpt by its kind and the first name that its scope gives it', () => {
		expect.assertions(1);

		expect(
			namedTriggers(
				'codex',
				plugins,
				[REVIEWER, TRIAGE, 'probe:body:commands/hello.md'],
				expected,
			),
		).toStrictEqual([
			{ plugin: 'probe', kind: 'agent', name: 'code-reviewer' },
			{ plugin: 'probe', kind: 'skill', name: 'hello' },
			{ plugin: 'probe', kind: 'skill', name: 'triage-v2' },
		]);
	});
});
