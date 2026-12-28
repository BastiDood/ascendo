import { expect, test } from 'vitest';

import { lostReasoning, type Reply } from './reasoning.ts';

const DROPPED = [{ type: 'thinking_dropped' }];

test('only the first request of the main thread shows whether the history lost its reasoning', () => {
	expect.assertions(4);

	const child = reply('tool', DROPPED);
	expect(lostReasoning([child, reply(null, DROPPED)])).toBe(true);
	expect(lostReasoning([child, reply(null, []), reply(null, DROPPED)])).toBe(false);
	expect(lostReasoning([reply(null, null)])).toBe(false);
	expect(lostReasoning([])).toBe(false);
});

function reply(parent: string | null, transformations: Reply['message']['input_transformations']) {
	return {
		parent_tool_use_id: parent,
		message: { input_transformations: transformations },
	} satisfies Reply;
}
