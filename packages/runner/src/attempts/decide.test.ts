import type { NonEmptyTuple, Writable } from 'type-fest';
import { assert, describe, expect, test } from 'vitest';

import { decide, endOf, reusableAttempts } from './decide.ts';
import {
	caseFacts,
	type BlockedFacts,
	type ConversationFacts,
	type Gate,
	type MessageFacts,
	type NeededScore,
	type ReplyFacts,
} from './facts.ts';
import type { Attempt } from './link.ts';
import { missingRecord } from './records.ts';

const NOTES = 'probe:body:skills/notes/SKILL.md';
const CURRENT = { [NOTES]: 'new' };
const EDITED = { [NOTES]: 'old' };

describe(decide, () => {
	test('stored Attempts that finished fill the slots and new ones the rest', () => {
		expect.assertions(2);
		const facts = factsOf([message(['last'], reply('a1'), reply('a2'), reply('a3'))]);
		expect(reuseOf(facts, 3)).toStrictEqual({ type: 'reused' });
		expect(attemptsOf(facts, 4)).toStrictEqual(['a1', 'a2', 'a3', 'new']);
	});

	test('the reads of a new Session rule out the Attempts that ran before the edit', () => {
		expect.assertions(2);
		const stored = ['a1', 'a2'].map(id => reply(id, { state: EDITED }));
		expect(attemptsOf(factsOf([message(['last'], ...stored)]), 3)).toStrictEqual([
			'a1',
			'a2',
			'new',
		]);

		const fresh = reply('b1', { observed: CURRENT });
		const facts = factsOf([message(['last'], ...stored, fresh)], { own: new Set(['b1']) });
		expect(attemptsOf(facts, 3)).toStrictEqual(['b1', 'new', 'new']);
	});

	test('an errored Session of this Invocation keeps its Attempt after an edit rules out a reply', () => {
		expect.assertions(1);
		const errored = { ...reply('b1', { after: 'a1' }), completed: false };
		const facts = factsOf(
			[
				message(
					['gate'],
					reply('a1', { state: EDITED }),
					reply('a2', { observed: CURRENT }),
				),
				message(['last'], errored),
			],
			{
				gates: gates('open', 'a1', 'a2'),
				resumable: resumable(true, 'a2'),
				own: new Set(['a2', 'b1']),
			},
		);
		expect(attemptsOf(facts, 2)).toStrictEqual(['a1>b1', 'a2']);
	});

	test('asks nothing about an Attempt that another Case rules out', () => {
		expect.assertions(1);
		const facts = factsOf(
			[
				message(['gate'], reply('a1')),
				message(['last']),
				{ ...message(['other']), path: [0, 2] },
			],
			{ resumable: resumable(false, 'a1') },
		);
		expect(attemptsOf(facts, 1, [1, 2])).toStrictEqual(['new']);
	});

	test('an edit drops the message that read it from every Attempt but no earlier one', () => {
		expect.assertions(2);
		const facts = factsOf(
			[
				message(['gate'], reply('a1', { state: EDITED }), reply('a2', { state: EDITED })),
				message(
					['last'],
					reply('b1', { state: EDITED, observed: EDITED, after: 'a1' }),
					reply('b2', { state: EDITED, after: 'a2' }),
				),
			],
			{ gates: gates('open', 'a1', 'a2'), resumable: resumable(true, 'a1', 'a2') },
		);
		expect(attemptsOf(facts, 2)).toStrictEqual(['a1', 'a2']);
		expect(reuseOf(facts, 2)).toStrictEqual({ type: 'changed', dependencies: [NOTES] });
	});

	test('an Attempt that lacks a message keeps its place before a finished one', () => {
		expect.assertions(2);
		const facts = factsOf(
			[
				message(['gate'], reply('a1', { scores: ['strict'] }), reply('a2')),
				message(['last'], reply('b2', { after: 'a2' })),
			],
			{ resumable: resumable(true, 'a1') },
		);
		expect(attemptsOf(facts, 1)).toStrictEqual(['a1']);
		expect(attemptsOf(facts, 2)).toStrictEqual(['a1', 'a2>b2']);
	});

	test('an Attempt counts for a Role only when it can serve each of its Cases', () => {
		expect.assertions(3);
		const facts = factsOf([
			message(['gate'], reply('a1', { local: false }), reply('a2')),
			message(['last'], reply('b1', { after: 'a1' }), reply('b2', { after: 'a2' })),
			{ ...message(['last'], reply('c2', { after: 'a2' })), path: [0, 2] },
		]);
		// Another Case never got its reply in the first Attempt. This machine cannot send its message.
		expect(attemptsOf(facts, 1, [1])).toStrictEqual(['a1>b1']);
		expect(attemptsOf(facts, 1, [1, 2])).toStrictEqual(['a2>b2>c2']);
		expect(attemptsOf(facts, 1, [2])).toStrictEqual(['a2>b2>c2']);
	});

	test('asks nothing about Attempts that nobody wants', () => {
		expect.assertions(1);
		const facts = factsOf([
			message(['gate'], reply('a1'), reply('a2')),
			message(['last'], reply('b1', { after: 'a1' })),
		]);
		expect(attemptsOf(facts, 1)).toStrictEqual(['a1>b1']);
	});

	test('an unfinished Attempt of another machine does not count', () => {
		expect.assertions(2);
		const facts = factsOf([
			message(['gate'], reply('a1', { local: false })),
			message(['last']),
		]);
		expect(attemptsOf(facts, 1)).toStrictEqual(['new']);
		expect(reuseOf(facts, 1)).toStrictEqual({ type: 'stranded' });
	});

	test('a Blocked record of another machine counts until an edit or a new Grader of a missed message', () => {
		expect.assertions(3);
		const first = message(['gate'], reply('a1', { local: false }));
		const known = { gates: gates('blocked', 'a1') };
		const facts = factsOf([first, missed([recordOf('a1')])], known);
		expect(attemptsOf(facts, 1)).toStrictEqual(['a1']);

		const other = { ...recordOf('a1'), scores: ['other'] };
		expect(attemptsOf(factsOf([first, missed([other])], known), 1)).toStrictEqual(['new']);

		const stale = [{ ...recordOf('a1'), state: EDITED }];
		const observing = reply('b9', { after: 'a9', observed: CURRENT });
		const edited = factsOf([first, missed(stale, observing)], known);
		expect(attemptsOf(edited, 1)).toStrictEqual(['new']);
	});

	test('an errored Session keeps its slot in the Invocation that ran it and is sent again later', () => {
		expect.assertions(2);
		const messages = [
			message(['gate'], reply('a1')),
			message(['last'], reply('b1', { after: 'a1', completed: false })),
		];
		const known = { gates: gates('open', 'a1'), resumable: resumable(true, 'a1') };
		const own = factsOf(messages, { ...known, own: new Set(['b1']) });
		expect(attemptsOf(own, 1)).toStrictEqual(['a1>b1']);
		expect(attemptsOf(factsOf(messages, known), 1)).toStrictEqual(['a1']);
	});

	test('an Attempt without a score that this machine can compute counts only when a Grader ended it before', () => {
		expect.assertions(4);
		const last = { digest: 'fresh', needsPriorWorkspace: true };
		expect(attemptsOf(factsOf(attempt(true)), 1)).toStrictEqual(['a1>b1']);
		expect(reuseOf(factsOf(attempt(false)), 1)).toStrictEqual({ type: 'unscored' });

		const [ask, yes] = attempt(false);
		const blocked = [{ ...recordOf('a1'), scores: ['fresh'] }];
		const facts = factsOf([ask, { ...yes, blocked }]);
		expect(attemptsOf(facts, 1)).toStrictEqual(['follow a1']);
		expect(attemptsOf({ ...facts, gates: gates('blocked', 'a1') }, 1)).toStrictEqual(['a1>b1']);

		function attempt(isLocal: boolean) {
			return [
				message(['gate'], reply('a1', { local: isLocal })),
				message([last], reply('b1', { after: 'a1', local: isLocal })),
			] as const;
		}
	});

	test('only a Session with local Evidence can have Resume Data', () => {
		expect.assertions(2);
		const facts = factsOf([
			message(['gate'], reply('a1'), reply('a2', { local: false })),
			message(['last']),
		]);
		expect(attemptsOf(facts, 1)).toStrictEqual(['resume a1']);
		const known = { ...facts, resumable: resumable(false, 'a1') };
		expect(reuseOf(known, 1)).toStrictEqual({ type: 'stranded' });
	});
});

test('a Case whose sibling rules out every Attempt names the reason of the sibling', () => {
	expect.assertions(1);
	const facts = factsOf([message(['gate'], reply('a1')), message(['last'])], {
		resumable: resumable(false, 'a1'),
	});
	const decision = decide(facts, [{ cases: [0, 1], attempts: 1 }]);
	assert(decision.kind === 'decided');
	expect(decision.reuse).toStrictEqual(
		new Map([
			[0, { type: 'stranded' }],
			[1, { type: 'stranded' }],
		]),
	);
});

function reuseOf(facts: ConversationFacts<ReplyFacts>, attempts: number) {
	const last = facts.messages.length - 1;
	const decision = decide(facts, [{ cases: [last], attempts }]);
	return decision.kind === 'decided' ? decision.reuse.get(last) : decision;
}

/** Each Attempt or each open question in one line. The request covers the last message by default. */
function attemptsOf(
	facts: ConversationFacts<ReplyFacts>,
	attempts: number,
	cases: Readonly<NonEmptyTuple<number>> = [facts.messages.length - 1],
) {
	const decision = decide(facts, [{ cases, attempts }]);
	if (decision.kind === 'ask') {
		return [
			...Iterator.from(decision.resume).map(({ id }) => `resume ${id}`),
			...Iterator.from(decision.follow).map(
				({ replies }) => `follow ${replies.map(({ id }) => id).join('>')}`,
			),
		];
	}

	const [chosen] = decision.chosen;
	return Array.from({ length: attempts }, (_, position) => {
		const attempt = chosen?.attempts[position];
		return typeof attempt === 'undefined' ? 'new' : idsOf(attempt);
	});
}

function idsOf(attempt: Attempt<ReplyFacts>) {
	return attempt
		.values()
		.map(({ id }) => id)
		.toArray()
		.join('>');
}

function resumable(isResumable: boolean, ...ids: readonly string[]) {
	return new Map(ids.map(id => [id, isResumable]));
}

/** The last message with the records of the Attempts that never got to it. */
function missed(blocked: readonly BlockedFacts[], ...sessions: readonly ReplyFacts[]) {
	return { ...message(['last'], ...sessions), blocked };
}

describe(endOf, () => {
	test('a stored Attempt retains the Unavailable prerequisite for the Scheduler', () => {
		expect.assertions(1);
		const facts = caseFacts(factsOf([message(['gate']), message(['last'])]), 1);
		const standing = {
			prerequisite: {
				case: 'ask',
				id: 'a1',
				index: 0,
				checks: [
					{
						kind: 'assertion',
						rationale: '',
						id: 'gate',
						value: null,
						weight: 1,
						reused: true,
						zeroOnFailure: false,
					},
				],
			},
		} as const;
		const { standing: actual } = endOf({ ...facts, gates: gates(standing, 'a1') }, [
			reply('a1'),
		]);
		expect(actual).toBe(standing);
	});

	test('a message without Blocking Graders is no open question', () => {
		expect.assertions(2);
		const facts = caseFacts(factsOf([message([]), message(['gate']), message(['last'])]), 2);
		const attempt = [reply('a1'), reply('b1')] as const;
		expect(endOf(facts, attempt)).toStrictEqual({ standing: 'unknown', replies: attempt });
		expect(endOf({ ...facts, gates: gates('open', 'b1') }, attempt)).toStrictEqual({
			standing: 'open',
			replies: attempt,
		});
	});
});

function gates(gate: Gate, ...ids: readonly string[]) {
	return new Map(ids.map(id => [id, gate]));
}

describe(missingRecord, () => {
	const first = message(['gate'], reply('a1'));
	const facts = caseFacts(factsOf([first, message(['last'])]), 1);
	const attempt = [reply('a1')] as const;

	test('a Blocked Attempt has one record for the current inputs', () => {
		expect.assertions(2);
		expect(missingRecord(facts, attempt, 0)).toStrictEqual(recordOf('a1'));
		expect(missingRecord({ ...facts, blocked: [recordOf('a1')] }, attempt, 0)).toBeUndefined();
	});

	test('a record for a new Grader keeps the state of the last one so that later edits still rule it out', () => {
		expect.assertions(1);
		const known = { session: 'a1', state: EDITED, scores: ['other'] };
		expect(missingRecord({ ...facts, blocked: [known] }, attempt, 0)).toStrictEqual({
			...recordOf('a1'),
			state: EDITED,
		});
	});
});

function message(
	scores: readonly (string | NeededScore)[],
	...sessions: readonly ReplyFacts[]
): FixtureMessage {
	const needed = scores.map(score =>
		typeof score === 'string' ? { digest: score, needsPriorWorkspace: false } : score,
	);
	return {
		scores: needed,
		blocking: needed,
		chain: { sessions, reached: new Set<string>(), broken: [] },
		blocked: [],
	};
}

/** Sessions start in the order of their IDs. */
function reply(
	id: string,
	{
		after,
		state = CURRENT,
		observed = {},
		completed = true,
		local = true,
		scores = ['gate', 'last'],
	}: ReplyOptions = {},
): ReplyFacts {
	return {
		id,
		startedAt: id,
		completed,
		state,
		observed,
		local,
		scores: new Set(scores),
		session: typeof after === 'undefined' ? {} : { continues: after },
	};
}

function factsOf(
	[first, ...others]: readonly FixtureMessage[],
	known: Partial<ConversationFacts<ReplyFacts>> = {},
): ConversationFacts<ReplyFacts> {
	if (typeof first === 'undefined') throw new TypeError('A conversation has a message.');

	const messages: Writable<ConversationFacts<ReplyFacts>['messages']> = [
		{ ...first, path: first.path ?? [0] },
	];
	for (const { path, ...next } of others) {
		// Every message follows the one before it.
		const { path: before } = messages.at(-1) ?? { path: [0] as const };
		messages.push({ ...next, path: path ?? [...before, messages.length] });
	}

	const digests = known.digests ?? new Map(Object.entries(CURRENT));
	return {
		messages,
		attempts: reusableAttempts(messages, digests, known.own),
		digests,
		gates: new Map<string, Gate>(),
		resumable: new Map<string, boolean>(),
		own: new Set<string>(),
		...known,
	};
}

function recordOf(session: string) {
	return { session, state: CURRENT, scores: ['last'] } satisfies BlockedFacts;
}

interface ReplyOptions extends Partial<
	Pick<ReplyFacts, 'state' | 'observed' | 'completed' | 'local'>
> {
	readonly after?: string;
	readonly scores?: readonly string[];
}

/** A message whose Graders all block. Its path depends on its place unless a test gives one. */
interface FixtureMessage extends Omit<MessageFacts<ReplyFacts>, 'path'> {
	readonly path?: MessageFacts<ReplyFacts>['path'];
}
