import type { PluginScope, Unit, UnitKind } from '@ascendo/core/adapter';
import { describe, expect, test } from 'vitest';

import { resolverOf } from './names.ts';

const PROBE = {
	name: 'probe',
	scope: {
		units: [
			unit('skills/triage.v2/SKILL.md', 'skill', ['triage-v2', 'triage-issues']),
			unit('commands/sub/hello.md', 'skill', ['sub:hello', 'greet']),
			unit('skills/review/SKILL.md', 'skill', ['review']),
			unit('agents/review.md', 'agent', ['review']),
		],
		executes: false,
		roots: [],
	} satisfies PluginScope,
};

function unit(anchor: string, kind: UnitKind, names: string[]) {
	return {
		anchor,
		kind,
		names,
		members: [{ path: anchor, part: 'body' }],
		includes: [],
		executes: false,
	} satisfies Unit;
}

/**
 * As the `init` message of Claude Code lists them. The list holds a name that the scope of `probe`
 * dropped.
 */
const LISTED = {
	skills: ['probe:triage-v2', 'probe:shared', 'doctor'],
	agents: ['general-purpose', 'Explore', 'probe:review'],
	slash_commands: ['probe:sub:hello', 'probe:triage-v2', 'probe:shared', 'compact'],
};

describe(resolverOf, () => {
	const resolve = resolverOf([PROBE], LISTED);

	test.for([
		['skill', 'probe:triage-v2', 'triage-v2', 'probe:skills/triage.v2/SKILL.md'],
		['skill', 'probe:triage-issues', 'triage-issues', 'probe:skills/triage.v2/SKILL.md'],
		['skill', 'probe:sub:hello', 'sub:hello', 'probe:commands/sub/hello.md'],
		['skill', 'probe:greet', 'greet', 'probe:commands/sub/hello.md'],
		['skill', 'probe:review', 'review', 'probe:skills/review/SKILL.md'],
		['agent', 'probe:review', 'review', 'probe:agents/review.md'],
	] as const)('resolves the %s %s by the scope', ([kind, name, own, expected]) => {
		expect.assertions(1);
		expect(resolve(kind, name)).toStrictEqual({
			type: 'unit',
			plugin: 'probe',
			name: own,
			unit: expected,
		});
	});

	test.for([
		['agent', 'general-purpose'],
		['skill', 'doctor'],
		['skill', 'compact'],
	] as const)('leaves the %s %s to Claude Code', ([kind, name]) => {
		expect.assertions(1);
		expect(resolve(kind, name)).toStrictEqual({ type: 'harness' });
	});

	test.for([
		// Claude Code falls back to a name in any plugin that ends with `:missing`.
		['skill', 'probe:missing'],
		// The scope dropped the name that two of its units share. Claude Code loads one of them.
		['skill', 'probe:shared'],
		['skill', 'triage-v2'],
		['skill', 'other:triage-v2'],
		// The `Agent` tool looks up no skill.
		['agent', 'probe:triage-v2'],
	] as const)('knows no place of the %s %s', ([kind, name]) => {
		expect.assertions(1);
		expect(resolve(kind, name)).toStrictEqual({ type: 'unknown' });
	});
});
