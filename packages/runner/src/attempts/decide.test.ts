import type { NonEmptyTuple } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { decide, endOf } from './decide.ts';
import type {
	BlockedFacts,
	ConversationFacts,
	Gate,
	MessageFacts,
	NeededScore,
	ReplyFacts,
} from './facts.ts';
import type { Attempt } from './link.ts';
import { missingRecord } from './records.ts';

const NOTES = 'probe:file:notes.md';
const CURRENT = { [NOTES]: 'new' };
const EDITED = { [NOTES]: 'old' };

describe(decide, () => {
	test('stored Attempts that finished fill the slots and new ones the rest', () => {
		expect.assertions(2);
		const facts = factsOf([message(['last'], reply('a1'), reply('a2'), reply('a3'))]);
		expect(decide(facts, 3)).toMatchObject({ held: 3, reuse: { type: 'reused' } });
		expect(slotsOf(facts, 4)).toStrictEqual(['finish a1', 'finish a2', 'finish a3', 'new']);
	});

	test('the reads of a new Session rule out the Attempts that ran before the edit', () => {
		expect.assertions(2);
		const stored = ['a1', 'a2'].map(id => reply(id, { state: EDITED }));
		expect(slotsOf(factsOf([message(['last'], ...stored)]), 3)).toStrictEqual([
			'finish a1',
			'finish a2',
			'new',
		]);

		const fresh = reply('b1', { observed: CURRENT });
		const facts = factsOf([message(['last'], ...stored, fresh)], { own: new Set(['b1']) });
		expect(slotsOf(facts, 3)).toStrictEqual(['finish b1', 'new', 'new']);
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
		expect(slotsOf(facts, 2)).toStrictEqual(['continue a1', 'continue a2']);
		expect(decide(facts, 2)).toMatchObject({ reuse: { type: 'changed', excerpts: [NOTES] } });
	});

	test('a looser Grader reopens a Blocked Attempt in its place before a finished one', () => {
		expect.assertions(3);
		const facts = factsOf(
			[
				message(['gate'], reply('a1', { scores: ['strict'] }), reply('a2')),
				message(['last'], reply('b2', { after: 'a2' })),
			],
			{ blocked: [recordOf('a1')], resumable: resumable(true, 'a1') },
		);
		expect(slotsOf(facts, 2)).toStrictEqual(['follow a1']);
		expect(slotsOf({ ...facts, gates: gates('open', 'a1') }, 2)).toStrictEqual([
			'continue a1',
			'finish a2>b2',
		]);
		expect(slotsOf({ ...facts, gates: gates('blocked', 'a1') }, 2)).toStrictEqual([
			'finish a1',
			'finish a2>b2',
		]);
	});

	test('an unfinished Attempt of another machine does not count', () => {
		expect.assertions(1);
		const facts = factsOf([
			message(['gate'], reply('a1', { local: false })),
			message(['last']),
		]);
		expect(decide(facts, 1)).toMatchObject({
			slots: [{ kind: 'new' }],
			held: 0,
			reuse: { type: 'stranded' },
		});
	});

	test('a Blocked record of another machine counts until an edit or a new Grader of a missed message', () => {
		expect.assertions(3);
		const first = message(['gate'], reply('a1', { local: false }));
		const known = { gates: gates('blocked', 'a1') };
		const facts = factsOf([first, message(['last'])], { ...known, blocked: [recordOf('a1')] });
		expect(slotsOf(facts, 1)).toStrictEqual(['finish a1']);

		const other = { ...recordOf('a1'), scores: ['other'] };
		expect(slotsOf({ ...facts, blocked: [other] }, 1)).toStrictEqual(['new']);

		const edited = factsOf(
			[first, message(['last'], reply('b9', { after: 'a9', observed: CURRENT }))],
			{ ...known, blocked: [{ ...recordOf('a1'), state: EDITED }] },
		);
		expect(slotsOf(edited, 1)).toStrictEqual(['new']);
	});

	test('an errored Session keeps its slot in the Invocation that ran it and is sent again later', () => {
		expect.assertions(2);
		const facts = factsOf(
			[
				message(['gate'], reply('a1')),
				message(['last'], reply('b1', { after: 'a1', completed: false })),
			],
			{ gates: gates('open', 'a1'), resumable: resumable(true, 'a1') },
		);
		expect(slotsOf({ ...facts, own: new Set(['b1']) }, 1)).toStrictEqual(['finish a1>b1']);
		expect(slotsOf(facts, 1)).toStrictEqual(['continue a1']);
	});

	test('an Attempt without a score that this machine can compute counts only when a Grader ended it before', () => {
		expect.assertions(4);
		const last = { digest: 'fresh', needsPriorWorkspace: true };
		expect(slotsOf(factsOf(attempt(true)), 1)).toStrictEqual(['finish a1>b1']);
		expect(decide(factsOf(attempt(false)), 1)).toMatchObject({
			slots: [{ kind: 'new' }],
			reuse: { type: 'unscored' },
		});

		const facts = factsOf(attempt(false), {
			blocked: [{ ...recordOf('a1'), scores: ['fresh'] }],
		});
		expect(slotsOf(facts, 1)).toStrictEqual(['follow a1']);
		expect(slotsOf({ ...facts, gates: gates('blocked', 'a1') }, 1)).toStrictEqual([
			'finish a1>b1',
		]);

		function attempt(isLocal: boolean) {
			return [
				message(['gate'], reply('a1', { local: isLocal })),
				message([last], reply('b1', { after: 'a1', local: isLocal })),
			];
		}
	});

	test('only a Session with local Evidence can have Resume Data', () => {
		expect.assertions(2);
		const facts = factsOf([
			message(['gate'], reply('a1'), reply('a2', { local: false })),
			message(['last']),
		]);
		expect(slotsOf(facts, 1)).toStrictEqual(['resume a1']);
		expect(decide({ ...facts, resumable: resumable(false, 'a1') }, 1)).toMatchObject({
			slots: [{ kind: 'new' }],
			reuse: { type: 'stranded' },
		});
	});
});

describe(endOf, () => {
	test('a message without Blocking Graders is no open question', () => {
		expect.assertions(2);
		const facts = factsOf([message([]), message(['gate']), message(['last'])]);
		const attempt = [reply('a1'), reply('b1')] as const;
		expect(endOf(facts, attempt)).toStrictEqual({ standing: 'unknown', index: 1 });
		expect(endOf({ ...facts, gates: gates('open', 'b1') }, attempt)).toStrictEqual({
			standing: 'open',
			index: 1,
		});
	});
});

describe(missingRecord, () => {
	const first = message(['gate'], reply('a1'));
	const facts = factsOf([first, message(['last'])]);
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

interface ReplyOptions extends Partial<
	Pick<ReplyFacts, 'state' | 'observed' | 'completed' | 'local'>
> {
	readonly after?: string;
	readonly scores?: readonly string[];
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

function message(
	scores: readonly (string | NeededScore)[],
	...sessions: readonly ReplyFacts[]
): MessageFacts<ReplyFacts> {
	return {
		scores: scores.map(score =>
			typeof score === 'string' ? { digest: score, needsPriorWorkspace: false } : score,
		),
		chain: { sessions, reached: new Set<string>(), broken: [] },
	};
}

function factsOf(
	[first, ...others]: readonly MessageFacts<ReplyFacts>[],
	known: Partial<ConversationFacts<ReplyFacts>> = {},
): ConversationFacts<ReplyFacts> {
	if (typeof first === 'undefined') throw new TypeError('A conversation has a message.');

	const messages: NonEmptyTuple<MessageFacts<ReplyFacts>> = [first, ...others];
	return {
		messages,
		digests: new Map(Object.entries(CURRENT)),
		blocked: [],
		gates: new Map<string, Gate>(),
		resumable: new Map<string, boolean>(),
		own: new Set<string>(),
		...known,
	};
}

function gates(gate: Gate, ...ids: readonly string[]) {
	return new Map(ids.map(id => [id, gate]));
}

function resumable(isResumable: boolean, ...ids: readonly string[]) {
	return new Map(ids.map(id => [id, isResumable]));
}

function recordOf(session: string) {
	return { session, state: CURRENT, scores: ['last'] } satisfies BlockedFacts;
}

/** Each slot or each open question in one line. */
function slotsOf(facts: ConversationFacts<ReplyFacts>, wanted: number) {
	const decision = decide(facts, wanted);
	switch (decision.kind) {
		case 'ask':
			return [
				...decision.resume.map(({ id }) => `resume ${id}`),
				...decision.follow.map(attempt => `follow ${idsOf(attempt)}`),
			];
		case 'decided':
			return decision.slots.map(slot =>
				slot.kind === 'new' ? 'new' : `${slot.kind} ${idsOf(slot.attempt)}`,
			);
	}
}

function idsOf(attempt: Attempt<ReplyFacts>) {
	return attempt.map(({ id }) => id).join('>');
}
