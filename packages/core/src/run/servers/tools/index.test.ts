import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { defineTool, type ToolResult } from '#contract/tool.ts';
import type { Fault } from '#contract/world.ts';
import { parseSuiteFile } from '#run/discover/parse.ts';

import { bindTools, listTools } from './index.ts';
import { HandlerModule, ToolModule, type HandlerContext } from './module.ts';

const MANIFEST = '+servers/docs/search/+tool.ts';

const SEARCH = defineTool({
	description: 'Search the documents.',
	annotations: { readOnlyHint: true },
	input: z.object({
		query: z.string().transform(value => value.toUpperCase()),
		limit: z.int().default(10),
	}),
	output: z.object({ count: z.int() }),
});

describe('tool manifests', () => {
	test('types the handler from the parsed input without wrapping it', () => {
		expect.assertions(1);
		const handler = SEARCH.handler(({ input, structured }) =>
			structured({ count: input.limit + input.query.length }),
		);
		expect(SEARCH.handler(handler)).toBe(handler);
	});

	test('rejects a name or handler in the manifest and invalid schemas', () => {
		expect.assertions(4);
		for (const change of [
			{ name: 'other' },
			{ handler: () => '' },
			{ input: {} },
			{ output: {} },
		]) {
			expect(() =>
				parseSuiteFile(MANIFEST, () =>
					ToolModule.parse({
						default: { ...SEARCH, manifest: { ...SEARCH.manifest, ...change } },
					}),
				),
			).toThrow(MANIFEST);
		}
	});

	test('passes parsed input to the handler and preserves the arguments for Graders', async () => {
		expect.assertions(5);
		const { server, calls } = searchServer(({ input, structured }) => {
			expect(input).toStrictEqual({ query: 'A', limit: 10 });
			return structured({ count: 1 });
		});
		expect(server.tools).toMatchObject([
			{
				name: 'search',
				annotations: { readOnlyHint: true },
				inputSchema: { type: 'object', required: ['query'] },
				outputSchema: { type: 'object', required: ['count'] },
			},
		]);
		await expect(server.call('search', { query: 'a' })).resolves.toMatchObject({
			structuredContent: { count: 1 },
		});
		await expect(server.call('search', { query: 'a', limit: '2' })).resolves.toMatchObject({
			isError: true,
		});
		const recorded = calls.get('search');
		expect(recorded?.[0]?.input).toStrictEqual({ query: 'a' });
	});

	test('rejects a structured result that violates the output schema', async () => {
		expect.assertions(1);
		const { server } = searchServer(({ structured }) => structured({ count: 'bad' }));
		await expect(server.call('search', { query: 'a' })).resolves.toMatchObject({
			isError: true,
		});
	});
});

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

function searchServer(
	handler: (context: HandlerContext) => ToolResult,
	faults: readonly Fault[] = [],
) {
	const {
		default: { manifest },
	} = parseSuiteFile(MANIFEST, () => ToolModule.parse({ default: SEARCH }));
	const { default: checked } = parseSuiteFile('+servers/docs/search/+handler.ts', () =>
		HandlerModule.parse({ default: handler }),
	);
	const tool = { name: 'search', tool: { ...manifest, handler: checked } };
	const { call, calls } = bindTools(
		{ id: 'docs', tools: [{ tool, faults }], db: {} },
		'credential',
		failure => {
			throw failure;
		},
	);
	return { server: { call, tools: listTools([tool]) }, calls };
}
