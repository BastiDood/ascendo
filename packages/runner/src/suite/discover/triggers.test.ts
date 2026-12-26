import type { Excerpt, Activation, PluginScope } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import { resolveTriggers, UnknownTriggerError, UnloadedTriggerError } from './cases/triggers.ts';

const TRIAGE = 'skills/triage.v2/SKILL.md';

const SCOPES = new Map([
	[
		'probe',
		new Map([
			[
				'claude',
				scope(
					anchor(TRIAGE, 'skill', 'triage-v2', 'triage-issues'),
					anchor('skills/review/SKILL.md', 'skill', 'review'),
					anchor('agents/review.md', 'agent', 'review'),
				),
			],
			['codex', scope(anchor(TRIAGE, 'skill', 'triage-issues'))],
		]),
	],
	['other', new Map([['claude', scope(anchor('agents/lint.md', 'agent', 'lint'))]])],
]);
const CLAUDE = { scopes: SCOPES, harnesses: ['claude'] };
const BOTH = { scopes: SCOPES, harnesses: ['claude', 'codex'] };

function scope(...excerpts: readonly Excerpt[]) {
	return { excerpts } satisfies Pick<PluginScope, 'excerpts'>;
}

function anchor(path: string, kind: Activation['kind'], ...names: Activation['names']) {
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

		expect(resolveTriggers('a', triggers, CLAUDE, ['probe'])).toStrictEqual({
			checked: ['skill', 'agent'],
			expected: [
				{
					plugin: 'probe',
					kind: 'skill',
					name: 'triage-v2',
					excerpts: new Map([['claude', `probe:body:${TRIAGE}`]]),
				},
			],
		});
	});

	test('resolves a skill and an agent of one name by their kinds', () => {
		expect.assertions(1);

		const review = { plugin: 'probe', name: 'review' };

		expect(
			resolveTriggers('a', { skills: [review], agents: [review] }, CLAUDE, ['probe']),
		).toStrictEqual({
			checked: ['skill', 'agent'],
			expected: [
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
			],
		});
	});

	test('rejects a skill that names only an agent', () => {
		expect.assertions(1);

		expect(() =>
			resolveTriggers(
				'a',
				{ skills: [{ plugin: 'other', name: 'lint' }], agents: [] },
				CLAUDE,
				['other'],
			),
		).toThrow(UnknownTriggerError);
	});

	test('names the harness for which a trigger names no excerpt', () => {
		expect.assertions(1);

		expect(() =>
			resolveTriggers(
				'a',
				{ skills: [{ plugin: 'probe', name: 'triage-v2' }], agents: [] },
				BOTH,
				['probe'],
			),
		).toThrow(expect.objectContaining({ name: UnknownTriggerError.name, harness: 'codex' }));
	});

	test('names the Case that declares an unknown trigger', () => {
		expect.assertions(1);

		expect(() =>
			resolveTriggers(
				'Case `intake/greet`',
				{ skills: [{ plugin: 'probe', name: 'missing' }], agents: [] },
				CLAUDE,
				['probe'],
			),
		).toThrow('Case `intake/greet` expects the skill `missing` of the plugin `probe`.');
	});

	test('rejects a trigger of a plugin that the case does not load', () => {
		expect.assertions(1);

		expect(() =>
			resolveTriggers(
				'a',
				{ skills: [], agents: [{ plugin: 'other', name: 'lint' }] },
				BOTH,
				['probe'],
			),
		).toThrow(UnloadedTriggerError);
	});
});
