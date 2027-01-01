import type { NonEmptyTuple } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { codeDigests, judgeDigests } from '#grading/index.ts';
import type { StoredRecord } from '#store/index.ts';
import { caseOf, checkOf } from '#suite/discover/cases/case.fixture.ts';
import type { PlannedMessage } from '#suite/index.ts';

import { StoredConversation } from './stored.ts';

const GATE = checkOf('gate.ts', { blockOnFailure: true });
const ASK = caseOf({ id: 'ask', graders: [GATE] });
const YES = caseOf({ id: 'yes', after: ASK });
const GRADERS = {
	codeDigests: codeDigests(
		async (_, { id }) => await Promise.resolve({ digest: `source of ${id}`, external: [] }),
	),
	judgeDigests: judgeDigests({ harness: 'stub', runtime: 'stub', settings: {} }),
};
type Score = typeof PASSED;
const PASSED = { kind: 'assertion' as const, rationale: '', value: true };
const FAILED = { kind: 'assertion' as const, rationale: '', value: false };

describe(StoredConversation, () => {
	test.for([
		['every score passes', { ask: PASSED, yes: PASSED }, 'nothing'],
		['the Case has no score', { ask: PASSED }, 'score'],
		// `asc run` could still block the Attempt.
		['a Blocking Grader before the Case has no score', { yes: PASSED }, 'score'],
		['a Blocking Grader before the Case failed', { ask: FAILED }, 'nothing'],
	] as const)('when %s', async ([, scores, lacks]) => {
		expect.assertions(1);
		const conversation = await listed([reply('ask')], [reply('yes', 'ask')], scores);
		const [run] = await conversation.runs(new Map([['yes', 1]]));
		expect(run?.lacks).toBe(lacks);
	});

	test('an Attempt that the Store lacks needs a Session', async () => {
		expect.assertions(1);
		const conversation = await listed([reply('ask')], [reply('yes', 'ask')], {
			ask: PASSED,
			yes: PASSED,
		});
		const runs = await conversation.runs(new Map([['yes', 2]]));
		expect(runs.map(({ lacks }) => lacks)).toStrictEqual(['nothing', 'session']);
	});
});

type Scores = Readonly<Record<string, Score>>;

/** The Case `yes` follows `ask`. `scores` holds the one score of each reply by the ID of its Session. */
async function listed(first: StoredRecord[], second: StoredRecord[], scores: Scores) {
	const messages: Readonly<NonEmptyTuple<PlannedMessage>> = [
		{ ...MESSAGE, case: ASK, key: 'ask', path: [0], isSelected: false, isFollowed: true },
		{ ...MESSAGE, case: YES, key: 'yes', path: [0, 1], isSelected: true, isFollowed: false },
	];
	return await StoredConversation.read(
		{
			condition: 'plugin',
			start: { id: ASK.id, digest: 'start', external: [] },
			digests: new Map<string, string>(),
			messages,
		},
		{
			store: {
				readChain: async key =>
					await Promise.resolve({
						sessions: key === 'ask' ? first : second,
						reached: new Set<string>(),
						broken: [],
					}),
				readBlocked: async () => await Promise.resolve([]),
				async readScore({ id }, { schema }) {
					await Promise.resolve();
					const score = scores[id];
					if (typeof score !== 'undefined') return schema.parse(score);
				},
				async readResume() {
					await Promise.resolve();
					throw new Error('Every Attempt of these tests has its last reply.');
				},
			},
			graders: GRADERS,
			version: '1',
		},
	);
}

const MESSAGE = { settings: {}, declared: { dependencies: new Set<string>(), files: [] } };

function reply(id: string, continues?: string): StoredRecord {
	const state: Record<string, string> = {};
	const session = {
		startedAt: id,
		version: '1',
		session: { errors: [] },
		triggers: [],
		state,
		observed: state,
		pessimized: [],
		disclosed: [],
	};
	return {
		id,
		chain: 'chain',
		directory: id,
		startedAt: id,
		completed: true,
		local: true,
		state,
		observed: state,
		scores: new Set<string>(),
		session: typeof continues === 'undefined' ? session : { ...session, continues },
	};
}
