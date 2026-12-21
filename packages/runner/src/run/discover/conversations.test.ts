import { describe, expect, test } from 'vitest';

import {
	groupConversationFiles,
	linkTurns,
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
			link([
				{ id: 'upload', after: 'greet' },
				{ id: 'greet' },
				{ id: 'refuse', after: 'greet' },
			]),
		).toStrictEqual(['greet -> upload', 'greet', 'greet -> refuse']);
	});

	test('builds a turn once, however many turns continue it', () => {
		expect.assertions(1);

		let built = 0;
		linkTurns(
			'intake',
			[{ id: 'greet' }, { id: 'upload', after: 'greet' }, { id: 'refuse', after: 'greet' }],
			({ id }) => {
				++built;
				return id;
			},
		);

		expect(built).toBe(3);
	});

	test('rejects a turn that continues an unknown turn', () => {
		expect.assertions(1);

		expect(() => link([{ id: 'upload', after: 'greet' }])).toThrow(TurnReferenceError);
	});

	test('rejects a cycle and names it', () => {
		expect.assertions(1);

		expect(() =>
			link([
				{ id: 'a', after: 'b' },
				{ id: 'b', after: 'a' },
			]),
		).toThrow(new TurnCycleError('intake', ['a', 'b', 'a']));
	});
});

/** Builds each turn as its ID and the ID of the parent it was handed. */
function link(turns: readonly TurnLink[]) {
	return linkTurns<TurnLink, string>('intake', turns, ({ id }, parent) =>
		typeof parent === 'undefined' ? id : `${parent} -> ${id}`,
	);
}
