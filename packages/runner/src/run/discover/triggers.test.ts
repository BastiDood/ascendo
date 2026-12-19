import type { Excerpt, Activation, PluginScope } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import {
	resolveTriggers,
	UnknownTriggerError,
	UnloadedTriggerError,
	type HarnessScopes,
} from './triggers.ts';

const TRIAGE = 'skills/triage.v2/SKILL.md';

const HARNESSES = [
	[
		'claude',
		new Map([
			[
				'probe',
				scope(
					anchor(TRIAGE, 'skill', ['triage-v2', 'triage-issues']),
					anchor('skills/review/SKILL.md', 'skill', ['review']),
					anchor('agents/review.md', 'agent', ['review']),
				),
			],
			['other', scope(anchor('agents/lint.md', 'agent', ['lint']))],
		]),
	],
	['codex', new Map([['probe', scope(anchor(TRIAGE, 'skill', ['triage-issues']))]])],
] satisfies HarnessScopes[];

function scope(...excerpts: readonly Excerpt[]) {
	return { excerpts, executes: false, roots: [] } satisfies PluginScope;
}

function anchor(path: string, kind: Activation['kind'], names: readonly string[]) {
	return {
		path,
		part: 'body',
		activation: { kind, names, includes: [], executes: false, surface: false },
	} satisfies Excerpt;
}

describe(resolveTriggers, () => {
	test('resolves every name of an excerpt to its ID for each harness', () => {
		expect.assertions(1);

		const triggers = { skills: [{ plugin: 'probe', name: 'triage-v2' }], agents: [] };

		expect(resolveTriggers('a', triggers, ['probe'], HARNESSES.slice(0, 1))).toStrictEqual([
			{
				plugin: 'probe',
				kind: 'skill',
				name: 'triage-v2',
				excerpts: new Map([['claude', `probe:body:${TRIAGE}`]]),
			},
		]);
	});

	test('resolves a skill and an agent of one name by their kinds', () => {
		expect.assertions(1);

		const review = { plugin: 'probe', name: 'review' };

		expect(
			resolveTriggers(
				'a',
				{ skills: [review], agents: [review] },
				['probe'],
				HARNESSES.slice(0, 1),
			),
		).toStrictEqual([
			{
				...review,
				kind: 'skill',
				excerpts: new Map([['claude', 'probe:body:skills/review/SKILL.md']]),
			},
			{
				...review,
				kind: 'agent',
				excerpts: new Map([['claude', 'probe:body:agents/review.md']]),
			},
		]);
	});

	test('rejects a skill that names only an agent', () => {
		expect.assertions(1);

		expect(() =>
			resolveTriggers(
				'a',
				{ skills: [{ plugin: 'other', name: 'lint' }], agents: [] },
				['other'],
				HARNESSES.slice(0, 1),
			),
		).toThrow(UnknownTriggerError);
	});

	test('names the harness for which a trigger names no excerpt', () => {
		expect.assertions(1);

		expect(() =>
			resolveTriggers(
				'a',
				{ skills: [{ plugin: 'probe', name: 'triage-v2' }], agents: [] },
				['probe'],
				HARNESSES,
			),
		).toThrow(expect.objectContaining({ name: UnknownTriggerError.name, harness: 'codex' }));
	});

	test('rejects a trigger of a plugin that the case does not load', () => {
		expect.assertions(1);

		expect(() =>
			resolveTriggers(
				'a',
				{ skills: [], agents: [{ plugin: 'other', name: 'lint' }] },
				['probe'],
				HARNESSES,
			),
		).toThrow(UnloadedTriggerError);
	});
});
