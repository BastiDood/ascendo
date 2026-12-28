import type { Excerpt, ExcerptId } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import type { ResolvedScope, ScopedCopy } from '#plugins/index.ts';
import { dependenciesOf } from '#plugins/scope/index.ts';

import { caseOf } from './discover/cases/case.fixture.ts';
import type { Case } from './discover/index.ts';
import { planConversations } from './plan.ts';

const ASK = caseOf({ id: 'refund/ask' });
const YES = caseOf({ id: 'refund/yes', after: ASK });
const NO = caseOf({ id: 'refund/no', after: ASK });
const START = { id: 'refund/ask', digest: 'start', external: [] };
const RUN = { harness: 'stub', runtime: 'stub', settings: {} };

describe(planConversations, () => {
	test('the Cases of one Root Case share one conversation in each Condition', () => {
		expect.assertions(2);
		const planned = plan([YES, ASK, NO]);
		expect(
			planned.map(({ condition, messages }) => [
				condition,
				messages.map(({ case: { id }, path }) => [id, path]),
			]),
		).toStrictEqual(
			['baseline', 'plugin'].map(condition => [
				condition,
				[
					['refund/ask', [0]],
					['refund/yes', [0, 1]],
					['refund/no', [0, 2]],
				],
			]),
		);
		expect(planned.every(({ start }) => start === START)).toBe(true);
	});

	test('a selected Case brings the message before it without a Run of its own', () => {
		expect.assertions(1);
		const [baseline] = plan([YES]);
		expect(
			baseline?.messages.map(({ isSelected, isFollowed }) => [isSelected, isFollowed]),
		).toStrictEqual([
			[false, true],
			[true, false],
		]);
	});

	test('only the Plugin Condition counts what `triggers` declares', () => {
		expect.assertions(1);
		const excerpt = 'probe:body:agents/reviewer.md' as const;
		const trigger = {
			plugin: 'probe',
			kind: 'agent',
			name: 'reviewer',
			excerpts: new Map([['stub', new Set([excerpt])]]),
		} as const;
		const reviewed = caseOf({
			plugins: ['probe'],
			triggers: { checked: ['agent'], expected: [trigger] },
		});
		const declared = plan([reviewed], reviewed).map(({ messages: [first] }) =>
			first.declared.dependencies.values().toArray(),
		);
		expect(declared).toStrictEqual([
			[],
			['probe:body:agents/reviewer.md', 'probe:body:skills/triage/SKILL.md'],
		]);
	});

	test('a Harness without a match keeps only the pattern, which can cover a deleted file', () => {
		expect.assertions(1);
		const trigger = {
			plugin: 'probe',
			kind: 'file',
			name: 'shared/*.md',
			excerpts: new Map([['other', new Set(['probe:file:shared/tone.md'] as const)]]),
		} as const;
		const reading = caseOf({
			plugins: ['probe'],
			triggers: { checked: ['file'], expected: [trigger] },
		});
		const [, plugin] = plan([reading], reading);
		expect(plugin?.messages[0].declared).toStrictEqual({
			dependencies: new Set<string>(),
			files: [{ plugin: 'probe', pattern: 'shared/*.md' }],
		});
	});

	test('each message uses the overrides of its own Case for the Harness', () => {
		expect.assertions(1);
		const root = caseOf({ id: 'a', overrides: new Map([['stub', { effort: 'low' }]]) });
		const next = caseOf({
			id: 'b',
			after: root,
			overrides: new Map([['stub', { effort: 'high' }]]),
		});
		const last = caseOf({
			id: 'c',
			after: next,
			overrides: new Map([['other', { effort: 'high' }]]),
		});
		const [baseline] = plan([last], root);
		expect(baseline?.messages.map(({ settings }) => settings)).toStrictEqual([
			{ effort: 'low' },
			{ effort: 'high' },
			{},
		]);
	});

	test('a declared skill with hidden code could read every loaded Plugin', () => {
		expect.assertions(1);
		const excerpt = 'probe:body:skills/hooked/SKILL.md' as const;
		const trigger = {
			plugin: 'probe',
			kind: 'skill',
			name: 'hooked',
			excerpts: new Map([['stub', new Set([excerpt])]]),
		} as const;
		const hooked = caseOf({
			plugins: ['probe'],
			triggers: { checked: ['skill'], expected: [trigger] },
		});
		const [, plugin] = plan([hooked], hooked);
		expect(plugin?.messages[0].declared.dependencies).toStrictEqual(new Set(['probe:*']));
	});

	test.for([
		['shared/tone.md', ['probe:file:shared/tone.md']],
		// A declared program reads what `dangerouslyDeclaredReads` lists.
		['bin/check.py', ['probe:file:bin/check.py', 'probe:file:shared/data.json']],
		['bin/other.py', ['probe:*']],
	] as const)('a declared `%s` counts as %o', ([path, dependencies]) => {
		expect.assertions(1);
		const trigger = {
			plugin: 'probe',
			kind: 'file',
			name: path,
			excerpts: new Map([['stub', new Set([`probe:file:${path}` as const])]]),
		} as const;
		const reading = caseOf({
			plugins: ['probe'],
			triggers: { checked: ['file'], expected: [trigger] },
		});
		const [, plugin] = plan([reading], reading);
		expect(plugin?.messages[0].declared).toStrictEqual({
			dependencies: new Set(dependencies),
			files: [{ plugin: 'probe', pattern: path }],
		});
	});
});

function plan(cases: readonly Case[], root = ASK) {
	return planConversations(
		{
			run: RUN,
			plugins: new Map([['probe', PROBE]]),
			starts: new Map([[root, START]]),
			followed: new Set([ASK]),
		},
		cases,
	);
}

const ACTIVATION = { includes: [], executes: false, surface: false };
const EXCERPTS = [
	{
		path: 'skills/triage/SKILL.md',
		part: 'body',
		activation: {
			...ACTIVATION,
			kind: 'skill',
			names: ['triage'],
		},
	},
	{
		path: 'agents/reviewer.md',
		part: 'body',
		activation: {
			...ACTIVATION,
			kind: 'agent',
			names: ['reviewer'],
			includes: ['body:skills/triage/SKILL.md'],
		},
	},
	{
		path: 'skills/hooked/SKILL.md',
		part: 'body',
		activation: {
			...ACTIVATION,
			kind: 'skill',
			names: ['hooked'],
			executes: true,
		},
	},
	{ path: 'shared/tone.md', part: 'file' },
	{ path: 'shared/data.json', part: 'file' },
	{ path: 'bin/check.py', part: 'file' },
	{ path: 'bin/other.py', part: 'file' },
] satisfies Excerpt[];
const SCOPE = {
	excerpts: EXCERPTS,
	roots: [],
	code: {
		closures: new Map([['bin/check.py', new Set(['bin/check.py', 'shared/data.json'])]]),
		programs: [],
		events: new Map<string, ReadonlySet<string>>(),
		resident: false,
	},
} satisfies ResolvedScope;

const PROBE: ScopedCopy = {
	name: 'probe',
	root: '/probe',
	files: [],
	packages: [],
	copy: 'probe',
	scope: SCOPE,
	dependencies: dependenciesOf('probe', SCOPE),
	digests: {
		full: 'full',
		surface: 'surface',
		scope: 'scope',
		opaque: false,
		dependencies: new Map<ExcerptId, string>(),
	},
};
