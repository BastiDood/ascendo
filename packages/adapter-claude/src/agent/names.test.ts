import type { PluginScope, Unit } from '@ascendo/core/adapter';
import { describe, expect, test } from 'vitest';

import { resolverOf } from './names.ts';

const PROBE = {
	name: 'probe',
	scope: {
		units: [
			unit('skills/triage.v2/SKILL.md', ['probe:triage-v2', 'probe:triage-issues']),
			unit('commands/sub/hello.md', ['probe:sub:hello', 'probe:greet']),
		],
		executes: false,
		roots: [],
	} satisfies PluginScope,
};

function unit(anchor: string, names: string[]) {
	return {
		anchor,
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
	agents: ['general-purpose', 'Explore'],
	slash_commands: ['probe:sub:hello', 'probe:triage-v2', 'probe:shared', 'compact'],
};

describe(resolverOf, () => {
	const resolve = resolverOf([PROBE], LISTED);

	test.for([
		['probe:triage-v2', 'probe:skills/triage.v2/SKILL.md'],
		['probe:triage-issues', 'probe:skills/triage.v2/SKILL.md'],
		['probe:sub:hello', 'probe:commands/sub/hello.md'],
		['probe:greet', 'probe:commands/sub/hello.md'],
	] as const)('resolves %s by the scope', ([name, expected]) => {
		expect.assertions(1);
		expect(resolve(name)).toStrictEqual({ type: 'unit', unit: expected });
	});

	test.for(['general-purpose', 'doctor', 'compact'])('leaves %s to Claude Code', name => {
		expect.assertions(1);
		expect(resolve(name)).toStrictEqual({ type: 'harness' });
	});

	test.for([
		// Claude Code falls back to a name in any plugin that ends with `:missing`.
		'probe:missing',
		// The scope dropped the name that two of its units share. Claude Code loads one of them.
		'probe:shared',
		'triage-v2',
		'other:triage-v2',
	])('knows no place of %s', name => {
		expect.assertions(1);
		expect(resolve(name)).toStrictEqual({ type: 'unknown' });
	});
});
