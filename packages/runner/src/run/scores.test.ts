import { join } from 'node:path';
import { create } from 'node:vfs';

import { assertion, database, file, pass, trace, workspace } from '@ascendo/core/presets';
import { assert, expect, test } from 'vitest';

import { caseOf, checkOf, judgeOf } from './discover/case.fixture.ts';
import { discoveredCheck } from './discover/check.fixture.ts';
import { codeDigests, judgeDigests } from './grade/index.ts';
import { canScoreAll, firstUnscored, gradingOf, PlannedCheck, ScorePlan } from './scores.ts';
import { Store, type StoredEntry } from './store.ts';

const EVIDENCE = { directory: 'evidence', ddl: {}, changes: [] };
const NO_SCORES = new Set<string>();
const NOTHING = { scores: new ScorePlan([], []) };
/** Another machine has the Evidence of this reply. */
const EARLIER = { scores: NO_SCORES };
const ASK = caseOf({ id: 'refund/ask' });
const KEYING = {
	codeDigests: codeDigests(async () => await Promise.resolve({ digest: 'source', external: [] })),
	judgeDigests: judgeDigests({ harness: 'stub', runtime: 'stub', settings: {} }),
};

test('requires the Evidence of an earlier message only for fresh grades that need the resumed Workspace', async () => {
	expect.assertions(2);
	const attempt = [EARLIER, { evidence: EVIDENCE, scores: NO_SCORES }];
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
			const graders = [checkOf('plan.ts', { check: discoveredCheck(check) })];
			const scores = await ScorePlan.create(KEYING, { subject: ASK, graders, judges: [] });
			return firstUnscored(attempt, [NOTHING, { scores }]);
		}),
	);
	const scores = await ScorePlan.create(KEYING, {
		subject: ASK,
		graders: [],
		judges: [judgeOf('plan.md')],
	});
	expect(eligibility).toStrictEqual([...Array.from({ length: 5 }), 1, 1, 1]);
	expect(firstUnscored(attempt, [NOTHING, { scores }])).toBe(1);
});

test('an earlier message runs only the Graders that can end the conversation', () => {
	expect.assertions(4);
	const blocker = checkOf('asks.ts', { blockOnFailure: true });
	const strict = judgeOf('names-order.md', { blockOnFailure: true });
	const ask = caseOf({
		id: 'refund/ask',
		graders: [blocker, checkOf('polite.ts')],
		judges: [strict, judgeOf('tone.md')],
	});
	const yes = caseOf({ id: 'refund/yes', after: ask });
	const { graders: checked, judges: judged } = gradingOf([ask, yes], ask);
	expect(checked).toStrictEqual([blocker]);
	expect(judged).toStrictEqual([strict]);

	const { graders: own, judges: all } = gradingOf([ask], ask);
	expect(own).toHaveLength(2);
	expect(all).toHaveLength(2);
});

test('needs local Evidence for uncached grades even with all reusable scores', () => {
	expect.assertions(4);
	const scores = new Set(['reads-end']);
	const { end } = file('plan.md');
	const readsEnd = checkOf('end.ts', { check: discoveredCheck(end.exists) });
	const stored = new PlannedCheck(readsEnd, 'reads-end');
	const reused = { scores: new ScorePlan([stored], []) };
	expect(firstUnscored([EARLIER, { scores }], [NOTHING, reused])).toBeUndefined();

	const uncached = new PlannedCheck(checkOf('always.ts'), null);
	const both = { scores: new ScorePlan([stored, uncached], []) };
	expect(firstUnscored([EARLIER, { scores }], [NOTHING, both])).toBe(1);
	expect(
		firstUnscored([EARLIER, { evidence: EVIDENCE, scores }], [NOTHING, both]),
	).toBeUndefined();
	// The Attempt never answered the second message.
	expect(firstUnscored([EARLIER], [NOTHING, both])).toBeUndefined();
});

test.for([
	{ score: 0, usable: true },
	{ score: 1, usable: false },
])(
	'a missing later score matters only when no reply before it is blocked: $score',
	async ({ score, usable }) => {
		expect.assertions(1);

		using fs = create();
		const root = fs.mount();
		const strict = checkOf('strict.ts', { blockOnFailure: true });
		const ask = await ScorePlan.create(KEYING, { subject: ASK, graders: [strict], judges: [] });
		const yes = await ScorePlan.create(KEYING, {
			subject: ASK,
			graders: [checkOf('yes.ts')],
			judges: [],
		});
		const [digest] = ask.checks.map(({ digest }) => digest);
		assert(typeof digest === 'string');

		// Another machine has the Evidence of both replies.
		const asked = entryOf(join(root, 'asked'), [digest]);
		const text = JSON.stringify({ value: score, score, rationale: 'Checked.' });
		await new Store(root, 'stub').writeScore(asked, digest, { shared: text, full: text });
		const attempt = [asked, entryOf(join(root, 'answered'), [])];
		await expect(canScoreAll(attempt, [{ scores: ask }, { scores: yes }])).resolves.toBe(
			usable,
		);
	},
);

function entryOf(directory: string, scores: readonly string[]) {
	return {
		id: directory,
		chain: 'chain',
		startedAt: 'start',
		completed: true,
		state: {},
		observed: {},
		directory,
		scores: new Set(scores),
		session: {
			startedAt: 'start',
			versions: ['1.0.0'],
			session: { errors: [] },
			triggers: [],
			state: {},
			observed: {},
			pessimized: [],
			disclosed: [],
		},
	} satisfies StoredEntry;
}
