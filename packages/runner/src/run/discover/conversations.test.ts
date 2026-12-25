import { describe, expect, test } from 'vitest';

import {
	groupConversationFiles,
	linkTurns,
	turnHarnesses,
	TurnCycleError,
	TurnReferenceError,
	type TurnLink,
} from './conversations.ts';

describe(groupConversationFiles, () => {
	test('a Turn with assertions must supply its prompt', () => {
		expect.assertions(1);
		expect(() =>
			groupConversationFiles(['+conversations/intake/upload/+graders/file.ts']),
		).toThrow('Turn `intake/upload` has no `+prompt.md`.');
	});

	test('groups the world, the workspace, and the public turns of each conversation', () => {
		expect.assertions(1);

		expect(
			groupConversationFiles([
				'+conversations/intake/upload/+prompt.md',
				'+conversations/intake/upload/+graders/consent.ts',
				'+conversations/intake/upload/+graders/ask.md',
				'+conversations/intake/+world.ts',
				'+conversations/intake/greet/+prompt.md',
				'+conversations/intake/_draft/+prompt.md',
				'+conversations/intake/+workspace',
				'+conversations/_wip/greet/+prompt.md',
			]),
		).toStrictEqual([
			{
				id: 'intake',
				world: '+conversations/intake/+world.ts',
				workspace: '+conversations/intake/+workspace',
				turns: [
					{
						id: 'greet',
						graders: [],
						judges: [],
						prompt: '+conversations/intake/greet/+prompt.md',
					},
					{
						id: 'upload',
						graders: [
							{
								id: 'consent.ts',
								file: '+conversations/intake/upload/+graders/consent.ts',
							},
						],
						judges: [
							{ id: 'ask.md', file: '+conversations/intake/upload/+graders/ask.md' },
						],
						prompt: '+conversations/intake/upload/+prompt.md',
					},
				],
			},
		]);
	});
});

describe(linkTurns, () => {
	test('builds each turn after its parent and hands over the built parent', () => {
		expect.assertions(1);

		expect(
			link(
				{ id: 'upload', after: 'greet' },
				{ id: 'greet' },
				{ id: 'refuse', after: 'greet' },
			),
		).toStrictEqual(['greet -> upload', 'greet', 'greet -> refuse']);
	});

	test('builds a turn once, however many turns continue it', () => {
		expect.assertions(1);

		let built = 0;
		linkTurns(
			'intake',
			({ id }) => {
				++built;
				return id;
			},
			[{ id: 'greet' }, { id: 'upload', after: 'greet' }, { id: 'refuse', after: 'greet' }],
		);

		expect(built).toBe(3);
	});

	test('rejects a turn that continues an unknown turn', () => {
		expect.assertions(1);

		expect(() => link({ id: 'upload', after: 'greet' })).toThrow(TurnReferenceError);
	});

	test('rejects a cycle and names it', () => {
		expect.assertions(1);

		expect(() => link({ id: 'a', after: 'b' }, { id: 'b', after: 'a' })).toThrow(
			new TurnCycleError('intake', ['a', 'b', 'a']),
		);
	});
});

describe(turnHarnesses, () => {
	const intake = [
		{
			id: 'intake',
			turns: [
				{ id: 'greet' },
				{ id: 'upload', after: 'greet' },
				{ id: 'review', after: 'upload' },
				{ id: 'unused' },
			],
		},
	];

	test('a shared Turn runs on every Harness of the Cases after it at any depth', () => {
		expect.assertions(1);
		expect(
			turnHarnesses(intake, [
				{ after: 'intake/upload', harness: new Set(['claude']) },
				{ after: 'intake/review', harness: new Set(['claude', 'codex']) },
				{ after: 'intake/greet', harness: new Set(['other']) },
				{ harness: new Set(['direct']) },
			]),
		).toStrictEqual(
			new Map([
				['intake/upload', new Set(['claude', 'codex'])],
				['intake/greet', new Set(['claude', 'codex', 'other'])],
				['intake/review', new Set(['claude', 'codex'])],
			]),
		);
	});

	test('ends at a cycle and at an unknown Turn', () => {
		expect.assertions(1);
		const turns = [
			{ id: 'a', after: 'b' },
			{ id: 'b', after: 'a' },
			{ id: 'c', after: 'missing' },
		];
		const harness = new Set(['claude']);
		expect(
			turnHarnesses(
				[{ id: 'intake', turns }],
				[
					{ after: 'intake/a', harness },
					{ after: 'intake/c', harness },
				],
			),
		).toStrictEqual(
			new Map([
				['intake/a', harness],
				['intake/b', harness],
				['intake/c', harness],
			]),
		);
	});
});

/** Builds each turn as its ID and the ID of the parent it was handed. */
function link(...turns: readonly TurnLink[]) {
	return linkTurns<TurnLink, string>(
		'intake',
		({ id }, parent) => (typeof parent === 'undefined' ? id : `${parent} -> ${id}`),
		turns,
	);
}
