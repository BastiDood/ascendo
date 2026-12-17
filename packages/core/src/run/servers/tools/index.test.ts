import { assert, describe, expect, expectTypeOf, test } from 'vitest';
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
	test('passes parsed input to the handler and preserves the arguments for Graders', async () => {
		expect.assertions(5);
		expectTypeOf(SEARCH.handler)
			.parameter(0)
			.parameter(0)
			.toHaveProperty('input')
			.toEqualTypeOf<{
				query: string;
				limit: number;
			}>();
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

		const searches = calls.get('search');
		assert(typeof searches !== 'undefined');

		const [recorded] = searches;

		assert(typeof recorded !== 'undefined');

		expect(recorded.input).toStrictEqual({ query: 'a' });
	});

	test('reports an invalid handler result before checking the output schema', async () => {
		expect.assertions(1);
		const { server } = searchServer(({ structured }) => structured([]));
		await expect(server.call('search', { query: 'a' })).rejects.toMatchObject({
			name: 'FakeToolError',
			cause: { name: 'InvalidToolResultError' },
		});
	});

	test('rejects a structured result that violates the output schema', async () => {
		expect.assertions(1);
		const { server } = searchServer(({ structured }) => structured({ count: 'bad' }));
		await expect(server.call('search', { query: 'a' })).resolves.toMatchObject({
			isError: true,
		});
	});
});

test('keeps the dispatched arguments when a caller reuses its object', async () => {
	expect.assertions(1);
	const { server, calls } = searchServer(() => 'credential');
	const args = { query: 'original' };
	const pending = server.call('search', args);
	args.query = 'changed';
	await pending;
	expect(calls.get('search')).toMatchObject([
		{ input: { query: 'original' }, result: { type: 'text', text: '{{ascendo:credential}}' } },
	]);
});

test('only handler execution counts even when every call returns a Tool error', async () => {
	expect.assertions(2);
	const { server, executed } = searchServer(
		({ error }) => error('missing'),
		[{ attempt: 1, error: 'busy' }],
	);
	await server.call('search', { query: 'a' });
	await server.call('search', {});
	expect(executed.size).toBe(0);

	await server.call('search', { query: 'b' });
	expect([...executed]).toStrictEqual(['+servers/docs/search/+handler.ts']);
});

test('numbers overlapping calls in dispatch order and faults the second before validation', async () => {
	expect.assertions(1);
	const { server, calls } = searchServer(
		({ call }) => String(call.attempt),
		[{ attempt: 2, error: 'busy' }],
	);
	await Promise.all([server.call('search', { query: 'a' }), server.call('search', {})]);
	expect(calls.get('search')).toStrictEqual([
		{
			dispatch: 1,
			returned: 4,
			attempt: 1,
			input: { query: 'a' },
			result: { type: 'text', text: '1' },
		},
		{
			dispatch: 2,
			returned: 3,
			attempt: 2,
			input: {},
			result: { type: 'error', text: 'busy' },
		},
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
	const tool = {
		name: 'search',
		manifest: MANIFEST,
		handler: '+servers/docs/search/+handler.ts',
		tool: { ...manifest, handler: checked },
	};

	let sequence = 0;
	const { call, calls, executed } = bindTools(
		{ id: 'docs', nextSequence: () => ++sequence, tools: [{ tool, faults }], db: {} },
		'credential',
		failure => {
			throw failure;
		},
	);
	return { server: { call, tools: listTools([tool]) }, calls, executed };
}
