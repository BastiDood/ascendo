import { assertion, database, file, pass, trace, workspace } from '@ascendo/core/presets';
import { expect, test } from 'vitest';

import { caseOf, checkOf, judgeOf } from '#run/discover/case.fixture.ts';
import { discoveredCheck } from '#run/discover/check.fixture.ts';
import { codeDigests, judgeDigests } from '#run/grade/index.ts';
import { PlannedCheck, ScorePlan } from '#run/scores.ts';

import { firstUnscored } from './unscored.ts';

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
