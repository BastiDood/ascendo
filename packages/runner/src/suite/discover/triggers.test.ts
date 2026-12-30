import type { Excerpt, Activation, PluginScope } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import {
	TriggerResolver,
	UnknownTriggerError,
	UnloadedTriggerError,
	type PromptTriggers,
} from './cases/triggers.ts';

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
					{ path: 'shared/tone.md', part: 'file' },
					{ path: 'shared/labels.md', part: 'file' },
				),
			],
			['codex', scope(anchor(TRIAGE, 'skill', 'triage-issues'))],
		]),
	],
	['other', new Map([['claude', scope(anchor('agents/lint.md', 'agent', 'lint'))]])],
]);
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

describe(TriggerResolver, () => {
	const TRIAGED = { plugin: 'probe', name: 'triage-v2' };

	test('resolves a name for each harness that finds it', () => {
		expect.assertions(1);
		const shared = { plugin: 'probe', name: 'triage-issues' };
		const triage = new Set([`probe:body:${TRIAGE}`]);
		expect(resolved({ skills: [TRIAGED, shared], agents: [] })).toStrictEqual({
			checked: ['skill', 'agent'],
			expected: [
				{
					...TRIAGED,
					kind: 'skill',
					excerpts: new Map([['claude', triage]]),
				},
				{
					...shared,
					kind: 'skill',
					excerpts: new Map([
						['claude', triage],
						['codex', triage],
					]),
				},
			],
		});
	});

	test('resolves a skill and an agent of one name by their kinds', () => {
		expect.assertions(1);
		const review = { plugin: 'probe', name: 'review' };
		const { expected } = resolved({ skills: [review], agents: [review] });
		expect(expected.map(({ excerpts }) => excerpts.get('claude'))).toStrictEqual([
			new Set(['probe:body:skills/review/SKILL.md']),
			new Set(['probe:body:agents/review.md']),
		]);
	});

	test('resolves a pattern to every on-demand file that no name invokes', () => {
		expect.assertions(1);
		const files = [{ plugin: 'probe', path: '**/*.md' }];
		expect(resolved({ files })).toMatchObject({
			checked: ['file'],
			expected: [
				{
					plugin: 'probe',
					kind: 'file',
					name: '**/*.md',
					excerpts: new Map([
						[
							'claude',
							new Set(['probe:file:shared/tone.md', 'probe:file:shared/labels.md']),
						],
					]),
				},
			],
		});
	});

	test.for([
		[
			'a pattern that matches only what a name invokes',
			{ files: [{ plugin: 'probe', path: 'skills/**' }] },
		],
		['a skill that names only an agent', { skills: [{ plugin: 'other', name: 'lint' }] }],
	] as const)('rejects %s', ([, prompt]) => {
		expect.assertions(1);
		expect(() => resolved(prompt, ['probe', 'other'])).toThrow(UnknownTriggerError);
	});

	test('identifies the Case that declares an unknown trigger', () => {
		expect.assertions(1);
		expect(() => resolved({ skills: [{ plugin: 'probe', name: 'missing' }] })).toThrow(
			'Case `a` expects the skill trigger `missing` in plugin `probe`.',
		);
	});

	test('rejects a trigger of a plugin that the case does not load', () => {
		expect.assertions(1);
		expect(() => resolved({ agents: [{ plugin: 'other', name: 'lint' }] })).toThrow(
			UnloadedTriggerError,
		);
	});
});

function resolved(prompt: PromptTriggers, plugins = ['probe']) {
	return new TriggerResolver(SCOPES).resolve({ owner: 'Case `a`', plugins }, prompt);
}
