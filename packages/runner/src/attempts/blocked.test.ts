import { file } from '@ascendo/core/presets';
import { expect, test } from 'vitest';

import { PlannedCheck, ScorePlan } from '#grading/index.ts';
import type { StoredEntry } from '#store/index.ts';
import { checkOf } from '#suite/discover/cases/case.fixture.ts';
import { discoveredCheck } from '#suite/discover/cases/check.fixture.ts';

import { BlockedAttempts } from './blocked.ts';
import type { StoredAttempt } from './link.ts';

const SKILL = 'probe:body:skills/refund/SKILL.md';
const EVIDENCE = { directory: 'evidence', ddl: {}, changes: [] };
const OLD = new Map([[SKILL, 'old']]);
const NEW = new Map([[SKILL, 'new']]);
const GRADER = checkOf('refunded.ts');
const REACHABLE = { [SKILL]: 'new' };
const RECORD = { session: 'ask', state: { [SKILL]: 'old' }, scores: ['middle', 'last'] };
const ASK = entryOf('ask');
const FIRST = entryOf('first');
const LOCAL = { ...ASK, evidence: EVIDENCE };

test('a record stands only for its own Session', () => {
	expect.assertions(2);
	expect(recorded([ASK])).toStrictEqual([ASK]);
	expect(recorded([entryOf('other')])).toBeUndefined();
});

test('an edit that rules out any later reply rules out the Blocked Attempts too', () => {
	expect.assertions(4);
	// No later reply read the file.
	expect(recorded([ASK], { digests: NEW })).toStrictEqual([ASK]);
	expect(recorded([ASK], { digests: NEW, reads: 1 })).toBeUndefined();
	expect(recorded([ASK], { digests: NEW, reads: 2 })).toBeUndefined();
	// An unreadable reply could have read it.
	expect(recorded([ASK], { digests: NEW, broken: 1 })).toBeUndefined();
});

test.for([
	{ message: 'middle', scores: ['edited', 'last'] },
	{ message: 'last', scores: ['middle', 'edited'] },
	{ message: 'uncached middle', scores: [null, 'last'] },
])('a new Grader of the $message message needs the Evidence of a Blocked Attempt', ({ scores }) => {
	expect.assertions(2);
	expect(recorded([ASK], { scores })).toBeUndefined();
	expect(recorded([LOCAL], { scores })).toStrictEqual([LOCAL]);
});

test('a Grader of the Workspace also needs the Evidence of the messages before', () => {
	expect.assertions(1);
	const { end } = file('plan.md');
	const check = checkOf('plan.ts', { check: discoveredCheck(end.exists) });
	const attempts = new BlockedAttempts({
		messages: [
			{ scores: planOf('first') },
			{ scores: planOf('ask') },
			{ scores: new ScorePlan([new PlannedCheck(check, 'edited')], []) },
		],
		digests: OLD,
		records: [RECORD],
	});
	expect(attempts.recorded([FIRST, LOCAL], chainsOf({}))).toBeUndefined();
});

test('an Attempt counts without the replies after its block', () => {
	expect.assertions(2);
	// They lack the scores of new Graders. No machine runs these Graders after a block.
	const attempt = [ASK, entryOf('middle'), entryOf('last')] as const;
	expect(recorded(attempt)).toStrictEqual([ASK]);
	// Without its own score, nobody knows whether a Grader still blocks it.
	expect(recorded([entryOf('ask', [])])).toBeUndefined();
});

test('a new record keeps the state of the last one so that later edits still rule it out', () => {
	expect.assertions(4);
	expect(missing({})).toBeUndefined();
	expect(missing({ scores: ['middle', 'edited'], digests: NEW })).toStrictEqual({
		session: 'ask',
		state: RECORD.state,
		scores: ['middle', 'edited'],
	});
	expect(missing({ digests: NEW, reads: 1 })).toStrictEqual({ ...RECORD, state: REACHABLE });
	expect(missing({ scores: [null, 'last'] })).toBeUndefined();
});

interface Inputs {
	readonly digests?: ReadonlyMap<string, string>;
	/** The index of the message with a reply that read the skill. */
	readonly reads?: number;
	/** The index of the message with an unreadable reply. */
	readonly broken?: number;
	/** The digests of the Graders of the middle and the last message. */
	readonly scores?: readonly (string | null)[];
}

function recorded(attempt: StoredAttempt, inputs: Inputs = {}) {
	return attemptsOf(inputs).recorded(attempt, chainsOf(inputs));
}

function missing(inputs: Inputs) {
	return attemptsOf(inputs).missing([ASK], 0, { chains: chainsOf(inputs), reachable: REACHABLE });
}

function attemptsOf({ digests = OLD, scores = ['middle', 'last'] }: Inputs) {
	const messages = ['ask', ...scores].map(digest => ({ scores: planOf(digest) }));
	return new BlockedAttempts({ messages, digests, records: [RECORD] });
}

function planOf(digest: string | null) {
	return new ScorePlan([new PlannedCheck(GRADER, digest)], []);
}

function chainsOf({ reads, broken }: Inputs) {
	return [0, 1, 2].map(index => ({
		sessions: [],
		reached: new Set(index === reads ? [SKILL] : []),
		broken: index === broken ? ['reply'] : [],
	}));
}

function entryOf(id: string, scores: readonly string[] = [id]) {
	return {
		id,
		chain: 'chain',
		startedAt: id,
		completed: true,
		state: {},
		observed: {},
		directory: id,
		scores: new Set(scores),
		session: {
			startedAt: id,
			version: '1.0.0',
			session: { errors: [] },
			triggers: [],
			state: {},
			observed: {},
			pessimized: [],
			disclosed: [],
		},
	} satisfies StoredEntry;
}
