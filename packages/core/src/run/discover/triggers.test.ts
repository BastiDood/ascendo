import { describe, expect, test } from 'vitest';

import type { PluginScope, Unit, UnitKind } from '#adapter/harness.ts';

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
					unit(TRIAGE, 'skill', ['triage-v2', 'triage-issues']),
					unit('skills/review/SKILL.md', 'skill', ['review']),
					unit('agents/review.md', 'agent', ['review']),
				),
			],
			['other', scope(unit('agents/lint.md', 'agent', ['lint']))],
		]),
	],
	['codex', new Map([['probe', scope(unit(TRIAGE, 'skill', ['triage-issues']))]])],
] satisfies HarnessScopes[];

function scope(...units: readonly Unit[]) {
	return { units, executes: false, roots: [] } satisfies PluginScope;
}

function unit(anchor: string, kind: UnitKind, names: readonly string[]) {
	return { anchor, kind, names, members: [], includes: [], executes: false } satisfies Unit;
}

describe(resolveTriggers, () => {
	test('resolves every name of a unit to its anchor for each harness', () => {
		expect.assertions(1);

		const triggers = { skills: [{ plugin: 'probe', name: 'triage-v2' }], agents: [] };

		expect(resolveTriggers('a', triggers, ['probe'], HARNESSES.slice(0, 1))).toStrictEqual([
			{
				plugin: 'probe',
				kind: 'skill',
				name: 'triage-v2',
				units: new Map([['claude', `probe:${TRIAGE}`]]),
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
				units: new Map([['claude', 'probe:skills/review/SKILL.md']]),
			},
			{ ...review, kind: 'agent', units: new Map([['claude', 'probe:agents/review.md']]) },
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

	test('names the harness for which a trigger names no unit', () => {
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
