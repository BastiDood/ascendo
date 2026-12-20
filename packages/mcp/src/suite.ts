import { resolve } from 'node:path';

import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { toolResult } from './error.ts';

const suite = z.string().default('evals').describe('Suite directory relative to the project root.');
const paths = {
	suite,
	marketplace: z
		.string()
		.default('.')
		.describe('Marketplace or single Plugin directory relative to the project root.'),
};

export function registerSuite(server: McpServer, root: string) {
	server.registerTool(
		'list_cases',
		{
			description:
				'List Pending Case IDs in Suite order. Loads trusted Suite code without starting Sessions.',
			inputSchema: z.strictObject({
				...paths,
				globs: z
					.array(z.string().min(1))
					.default([])
					.describe('Match Case IDs or Groups. An empty list selects every Case.'),
			}),
			outputSchema: z.strictObject({ cases: z.array(z.string()) }),
			annotations: { readOnlyHint: false, openWorldHint: true },
		},
		async ({ suite, marketplace, globs }) => {
			const { listCases } = await import('@ascendo/runner/list/isolated');
			const cases = await listCases({
				root,
				suite: resolve(root, suite),
				source: resolve(root, marketplace),
				globs,
			});
			return {
				structuredContent: { cases },
				content: [{ type: 'text', text: `Pending Cases: ${cases.length}.` }],
			};
		},
	);

	server.registerTool(
		'clean_artifacts',
		{
			description:
				'Delete reports, HTML pages, raw logs, interrupted writes, and unused Store evidence across the entire project. The `suite` and `marketplace` paths determine reuse only. Loads trusted Suite code. Keeps Pins.',
			inputSchema: z.strictObject({
				...paths,
				aggressive: z
					.boolean()
					.default(false)
					.describe(
						'Keep only reusable Generations and plans for a `full` Invocation of the entire Suite.',
					),
			}),
			outputSchema: z.strictObject({
				sessions: z.int().nonnegative(),
				bytes: z.int().nonnegative().describe('Bytes of deleted Sessions.'),
				directories: z.array(z.string()),
			}),
			annotations: { readOnlyHint: false, destructiveHint: true },
		},
		async ({ suite, marketplace, aggressive }) => {
			const { clean } = await import('@ascendo/runner/clean/isolated');
			const structuredContent = await clean({
				root,
				suite: resolve(root, suite),
				source: resolve(root, marketplace),
				aggressive,
			});
			return {
				structuredContent,
				content: [
					{
						type: 'text',
						text: `Deleted ${structuredContent.sessions} Sessions (${structuredContent.bytes} bytes) and cleared local artifacts. Pins retained.`,
					},
				],
			};
		},
	);

	server.registerTool(
		'sync_suite',
		{
			description:
				'Overwrite generated Fake Server types and `.ascendo/.gitignore` without executing Suite code.',
			inputSchema: z.strictObject({ suite }),
			outputSchema: z.strictObject({
				output: z.string().describe('Path of the generated types.'),
				servers: z.int().nonnegative(),
				tools: z.int().nonnegative(),
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ suite }) => {
			const { sync } = await import('@ascendo/runner/sync');
			const structuredContent = await toolResult(sync({ root, suite: resolve(root, suite) }));
			return {
				structuredContent,
				content: [
					{
						type: 'text',
						text: `Wrote \`${structuredContent.output}\` for ${structuredContent.servers} Fake Servers and ${structuredContent.tools} Tools.`,
					},
				],
			};
		},
	);
}
