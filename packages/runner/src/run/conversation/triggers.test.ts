import type { Excerpt, Invoked } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import { dependenciesOf } from '#plugins/scope/index.ts';
import type { HarnessTrigger } from '#suite/discover/index.ts';

import { namedTriggers, triggersOf } from './triggers.ts';

const TRIAGE = 'probe:body:skills/triage.v2/SKILL.md';
const REVIEWER = 'probe:body:agents/reviewer.md';
const LABELS = 'probe:file:shared/labels.md';

describe(triggersOf, () => {
	test('keeps each excerpt once, whatever name fired it, and the files that a call named', () => {
		expect.assertions(1);

		const invoked = [
			{ kind: 'skill', plugin: 'probe', name: 'triage-v2', excerpt: TRIAGE },
			{ kind: 'agent', plugin: 'probe', name: 'code-reviewer', excerpt: REVIEWER },
			{ kind: 'skill', name: 'compact' },
			{ kind: 'skill', plugin: 'probe', name: 'triage-issues', excerpt: TRIAGE },
		] satisfies Invoked[];

		expect(triggersOf(invoked, [LABELS])).toStrictEqual([REVIEWER, TRIAGE, LABELS]);
	});
});

describe(namedTriggers, () => {
	const expected = [
		{
			plugin: 'probe',
			kind: 'skill',
			name: 'triage-v2',
			excerpts: new Set([TRIAGE]),
		},
		{
			plugin: 'probe',
			kind: 'skill',
			name: 'triage-issues',
			excerpts: new Set([TRIAGE]),
		},
	] satisfies HarnessTrigger[];
	const activation = { includes: [], executes: false, surface: false };
	const excerpts = [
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
		{ path: 'shared/labels.md', part: 'file' },
		{ path: 'shared/tone.md', part: 'file' },
	] satisfies Excerpt[];
	const dependencies = dependenciesOf('probe', { excerpts, code: null });
	const plugins = new Map([['probe', { dependencies }]]);

	test('names a fired excerpt after every expected trigger that names it', () => {
		expect.assertions(1);

		expect(namedTriggers(plugins, [TRIAGE], expected)).toStrictEqual([
			{ plugin: 'probe', kind: 'skill', name: 'triage-issues' },
			{ plugin: 'probe', kind: 'skill', name: 'triage-v2' },
		]);
	});

	test('names any other fired excerpt by its kind and the first name that its scope gives it', () => {
		expect.assertions(1);

		expect(
			namedTriggers(plugins, [REVIEWER, TRIAGE, 'probe:body:commands/hello.md'], []),
		).toStrictEqual([
			{ plugin: 'probe', kind: 'agent', name: 'code-reviewer' },
			{ plugin: 'probe', kind: 'skill', name: 'hello' },
			{ plugin: 'probe', kind: 'skill', name: 'triage-v2' },
		]);
	});

	test('names several files after the one pattern that they match and any other by its path', () => {
		expect.assertions(1);
		const pattern = {
			plugin: 'probe',
			kind: 'file',
			name: 'shared/l*',
			excerpts: new Set([LABELS, 'probe:file:shared/links.md']),
		} satisfies HarnessTrigger;
		const fired = [LABELS, 'probe:file:shared/links.md', 'probe:file:shared/tone.md'] as const;
		expect(namedTriggers(plugins, fired, [pattern])).toStrictEqual([
			{ plugin: 'probe', kind: 'file', name: 'shared/l*' },
			{ plugin: 'probe', kind: 'file', name: 'shared/tone.md' },
		]);
	});
});
