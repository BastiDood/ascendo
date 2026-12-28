import { expect, test } from 'vitest';

import type { StoredRecord } from '#store/index.ts';
import { caseOf } from '#suite/discover/cases/case.fixture.ts';
import type { PlannedConversation } from '#suite/index.ts';

import { keptSessions } from './kept.ts';

const SKILL = 'probe:body:skills/triage/SKILL.md';

test.for([
	['superseded', ['new']],
	['unused', ['old', 'new']],
] as const)(
	'`%s` keeps %o after an edit of a skill that only `triggers` names',
	async ([scope, ids]) => {
		expect.assertions(1);
		const stored = [sessionOf('old', 'before the edit'), sessionOf('new', 'after the edit')];
		const chain = { sessions: stored, reached: new Set<string>(), broken: [] };
		const kept = await keptSessions(
			[CONVERSATION],
			{ get: async () => await Promise.resolve(chain) },
			scope,
		);
		expect(kept).toStrictEqual(new Map([['key', new Set(ids)]]));
	},
);

test('`superseded` drops a Session from before the deletion of a file that `triggers` covers', async () => {
	expect.assertions(1);
	const stored = sessionOf('old', 'after the edit');
	const session = {
		...stored,
		state: { ...stored.state, 'probe:file:shared/old.md': 'before the deletion' },
	};
	const chain = { sessions: [session], reached: new Set<string>(), broken: [] };
	const kept = await keptSessions(
		[CONVERSATION],
		{ get: async () => await Promise.resolve(chain) },
		'superseded',
	);
	expect(kept).toStrictEqual(new Map([['key', new Set<string>()]]));
});

const CONVERSATION: PlannedConversation = {
	condition: 'plugin',
	start: { id: 'refund', digest: 'start', external: [] },
	digests: new Map([[SKILL, 'after the edit']]),
	messages: [
		{
			case: caseOf(),
			key: 'key',
			settings: {},
			path: [0],
			isSelected: true,
			isFollowed: false,
			declared: {
				dependencies: new Set([SKILL]),
				files: [{ plugin: 'probe', pattern: 'shared/**' }],
			},
		},
	],
};

/** No Session used the skill. */
function sessionOf(id: string, digest: string): StoredRecord {
	const state = { [SKILL]: digest };
	const observed: Record<string, string> = {};
	const session = {
		startedAt: id,
		version: '1',
		session: { errors: [] },
		triggers: [],
		state,
		observed,
		pessimized: [],
		disclosed: [],
	};
	return {
		id,
		chain: 'key',
		directory: id,
		startedAt: id,
		completed: true,
		local: true,
		state,
		observed,
		scores: new Set<string>(),
		session,
	};
}
