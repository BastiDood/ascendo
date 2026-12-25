import type { AdapterSettings } from '@ascendo/core';
import { assertion, database, file, pass, trace, workspace } from '@ascendo/core/presets';
import type { Writable } from 'type-fest';
import { expect, test } from 'vitest';

import type { Start } from './chain.ts';
import { discoveredCheck } from './discover/check.fixture.ts';
import type { Turn } from './discover/index.ts';
import { codeDigests, judgeDigests } from './grade/index.ts';
import { canScore, neededScores } from './grading.ts';
import type { StoredEntry } from './store.ts';

const EVIDENCE = { directory: 'evidence', ddl: {}, changes: [] };
const WORLD = { kind: 'world', world: [], digest: 'start' } satisfies Start;
const TURN = {
	id: 'ask',
	directory: 'setup/ask',
	conversation: { id: 'setup', directory: 'setup' },
	prompt: 'Make a plan.',
	triggers: { checked: [], expected: [] },
	overrides: new Map<string, AdapterSettings>(),
	plugins: [],
	world: [],
	graders: [],
	judges: [],
} satisfies Turn;
const KEYING = {
	codeDigests: codeDigests(async () => await Promise.resolve('source')),
	judgeDigests: judgeDigests({ harness: 'stub', runtime: 'stub', settings: {} }),
};

test('requires earlier Turn Evidence only for fresh grades that need the resumed Workspace', async () => {
	expect.assertions(2);
	const withEvidence = { evidence: EVIDENCE, scores: new Set<string>() };
	const scoresOnlyAncestor = recording('first', WORLD, false);
	const start = recording('second', scoresOnlyAncestor, true);
	const { initial, start: resumed, end, changed } = file('plan.md');
	const checks = [
		assertion({}, () => pass('The check ran.')),
		assertion({ trace }, () => pass('The check ran.')),
		assertion({ db: database('docs') }, () => pass('The check ran.')),
		initial.exists,
		changed,
		resumed.exists,
		end.exists,
		assertion({ workspace }, () => pass('The check ran.')),
	];
	const eligibility = await Promise.all(
		checks.map(async check => {
			const needed = await neededScores(KEYING, {
				...TURN,
				graders: [
					{ id: 'plan.ts', grader: { check: discoveredCheck(check), cache: true } },
				],
			});
			return canScore(withEvidence, start, needed);
		}),
	);
	const judge = await neededScores(KEYING, {
		...TURN,
		judges: [
			{
				id: 'plan.md',
				frontMatter: { votes: 1 },
				overrides: new Map([['stub', {}]]),
				rubric: 'Check the plan.',
			},
		],
	});
	expect(eligibility).toStrictEqual([true, true, true, true, true, false, false, false]);
	expect(canScore(withEvidence, start, judge)).toBe(false);
});

test('needs local Evidence for uncached grades even with all reusable scores', () => {
	expect.assertions(3);
	const scoresOnlyAncestor = recording('first', WORLD, false);
	const scores = new Set(['workspace']);
	const stored = { digest: 'workspace', needsPriorWorkspace: true };
	const uncached = { digest: null, needsPriorWorkspace: false };
	expect(canScore({ scores }, scoresOnlyAncestor, [stored])).toBe(true);
	expect(canScore({ scores }, scoresOnlyAncestor, [stored, uncached])).toBe(false);
	expect(canScore({ evidence: EVIDENCE, scores }, scoresOnlyAncestor, [stored, uncached])).toBe(
		true,
	);
});

function recording(id: string, origin: Start, local: boolean) {
	const observed = { whole: [], excerpts: {} };
	const entry: Writable<StoredEntry> = {
		id,
		chain: 'chain',
		startedAt: '2026-01-01T00:00:00Z',
		completed: true,
		state: {},
		observed,
		directory: id,
		scores: new Set<string>(),
		session: {
			startedAt: '2026-01-01T00:00:00Z',
			versions: ['1.0.0'],
			session: { errors: [] },
			triggers: [],
			state: {},
			observed,
			pessimized: [],
			disclosed: [],
		},
	};
	if (local) entry.evidence = EVIDENCE;
	return {
		kind: 'turn',
		job: {
			turn: TURN,
			condition: 'plugin',
			before: null,
			judgeSteps: 0,
			downstream: 0,
			priority: 0,
		},
		origin,
		entry,
		world: [],
		digest: id,
	} satisfies Start;
}
