import { expect, test } from 'vitest';
import { z } from 'zod';

import type { ToolResult } from '#contract/tool.ts';
import type { Fault } from '#contract/world.ts';
import { parseSuiteFile } from '#run/discover/parse.ts';

import { bindTools, listTools } from './index.ts';
import { ToolModule, type HandlerContext } from './module.ts';

test('numbers overlapping calls in dispatch order and faults the second before validation', async () => {
	expect.assertions(1);
	const { server, calls } = searchServer(
		({ call }) => String(call.attempt),
		[{ attempt: 2, error: 'busy' }],
	);
	await Promise.all([server.call('search', { query: 'a' }), server.call('search', {})]);
	expect(calls.get('search')).toStrictEqual([
		{ attempt: 1, input: { query: 'a' }, result: { type: 'text', text: '1' } },
		{ attempt: 2, input: {}, result: { type: 'error', text: 'busy' } },
	]);
});

function searchServer(handler: (context: HandlerContext) => ToolResult, faults: readonly Fault[]) {
	const { default: search } = parseSuiteFile('+servers/docs/search.ts', () =>
		ToolModule.parse({
			default: {
				description: 'Search the documents.',
				input: z.object({ query: z.string() }),
				handler,
			},
		}),
	);
	const tool = { name: 'search', tool: search };
	const { call, calls } = bindTools(
		{ id: 'docs', tools: [{ tool, faults }], db: {} },
		'credential',
		error => {
			throw error;
		},
	);
	return { server: { call, tools: listTools([tool]) }, calls };
}
