import { expect, test } from 'vitest';

import { normalizeMessages } from './transcript.ts';

test('keeps interrupted blocks together and separates the next response', () => {
	expect.assertions(1);

	const messages = normalizeMessages('Ask', [
		assistant('first', 'Checking.'),
		{ ...assistant('first', 'Still work'), aborted: true as const },
		assistant('second', 'Done.'),
	]);

	expect(messages).toStrictEqual([
		{ role: 'user', parts: [{ type: 'text', text: 'Ask' }] },
		{
			role: 'assistant',
			phase: 'partial_answer',
			parts: [
				{ type: 'text', text: 'Checking.' },
				{ type: 'text', text: 'Still work' },
			],
		},
		{ role: 'assistant', parts: [{ type: 'text', text: 'Done.' }] },
	]);
});

test('withdraws only the blocks named by a replacement before assembling the reply', () => {
	expect.assertions(1);

	const dropped = assistant('answer', 'Draft.');
	const messages = normalizeMessages('Ask', [
		assistant('answer', 'Kept.'),
		dropped,
		{ ...assistant('answer', 'Corrected.'), supersedes: [dropped.uuid] },
	]);

	expect(messages).toMatchObject([
		{ role: 'user' },
		{ role: 'assistant', parts: [{ text: 'Kept.' }, { text: 'Corrected.' }] },
	]);
});

function assistant(id: string, text: string) {
	return {
		type: 'assistant' as const,
		uuid: `block-of-${id}-text-${text}` as const,
		parent_tool_use_id: null,
		message: { id, content: [{ type: 'text' as const, text, citations: null }] },
	};
}
