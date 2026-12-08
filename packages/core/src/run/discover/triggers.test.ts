import { describe, expect, test } from 'vitest';

import type { PluginScope, Unit } from '#adapter/harness.ts';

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
					unit(TRIAGE, ['probe:triage-v2', 'probe:triage-issues']),
					unit('agents/reviewer.md', ['probe:code-reviewer']),
				),
			],
			['other', scope(unit('agents/lint.md', ['other:lint']))],
		]),
	],
	['codex', new Map([['probe', scope(unit(TRIAGE, ['probe:triage-issues']))]])],
] satisfies HarnessScopes[];

function scope(...units: readonly Unit[]) {
	return { units, executes: false, roots: [] } satisfies PluginScope;
}

function unit(anchor: string, names: readonly string[]) {
	return { anchor, names, members: [], includes: [], executes: false } satisfies Unit;
}

describe(resolveTriggers, () => {
	test('resolves every name of a unit to its anchor for each harness', () => {
		expect.assertions(1);

		const triggers = [
			{ plugin: 'probe', name: 'triage-v2' },
			{ plugin: 'probe', name: 'code-reviewer' },
		];

		expect(resolveTriggers('a', triggers, ['probe'], HARNESSES.slice(0, 1))).toStrictEqual([
			{ ...triggers[0], units: new Map([['claude', `probe:${TRIAGE}`]]) },
			{ ...triggers[1], units: new Map([['claude', 'probe:agents/reviewer.md']]) },
		]);
	});

	test('names the harness for which a trigger names no unit', () => {
		expect.assertions(1);

		expect(() =>
			resolveTriggers('a', [{ plugin: 'probe', name: 'triage-v2' }], ['probe'], HARNESSES),
		).toThrow(expect.objectContaining({ name: UnknownTriggerError.name, harness: 'codex' }));
	});

	test('rejects a trigger of a plugin that the case does not load', () => {
		expect.assertions(1);

		expect(() =>
			resolveTriggers('a', [{ plugin: 'other', name: 'lint' }], ['probe'], HARNESSES),
		).toThrow(UnloadedTriggerError);
	});
});
