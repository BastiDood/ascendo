import { resolve } from 'node:path';

import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { toolResult } from './error.ts';
import { paths, selection } from './selection.ts';

export function registerSuite(server: McpServer, root: string) {
	server.registerTool(
		'list_cases',
		{
			description:
				'Check which Cases need new Sessions before calling `run_suite`. Executes trusted Suite code without starting Sessions. Use while the checkout is idle.',
			inputSchema: z
				.strictObject(selection)
				.describe('Select Cases from the Suite against the specified Plugin Source.'),
			outputSchema: z.strictObject({
				cases: z
					.array(z.string())
					.describe(
						'Pending Case IDs in Suite order. An empty list means no selected Case needs a new Session.',
					),
			}),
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
				'Get authorization before deleting artifacts across the entire project. Removes local reports, HTML pages, raw logs, interrupted writes, and unused Store evidence. Executes trusted Suite code. Wait for active Sessions to stop. Pins survive cleanup.',
			inputSchema: z
				.strictObject({
					...paths,
					aggressive: z
						.boolean()
						.default(false)
						.describe(
							'Keep only Generations and plans reusable by a whole-Suite `full` Invocation. Reverting edits may require new Sessions.',
						),
				})
				.describe(
					'`suite` and `marketplace` determine which evidence to keep. Neither limits the scope of deletion.',
				),
			outputSchema: z
				.strictObject({
					sessions: z.int().nonnegative().describe('Deleted Session count.'),
					bytes: z.int().nonnegative().describe('Bytes of deleted Sessions.'),
					directories: z
						.array(z.string())
						.describe('Local artifact directories cleared.'),
				})
				.describe('`sessions` and `bytes` exclude artifacts cleared from `directories`.'),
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
				'Regenerate types after adding, removing, or renaming Fake Servers or Tools. Overwrites generated declarations and `.ascendo/.gitignore` without executing Suite code.',
			inputSchema: z.strictObject({ suite: paths.suite }),
			outputSchema: z
				.strictObject({
					output: z.string().describe('Path of the generated types.'),
					servers: z.int().nonnegative().describe('Number of Fake Servers.'),
					tools: z.int().nonnegative().describe('Total Tool count across Fake Servers.'),
				})
				.describe('Counts cover the declarations written to `output`.'),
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
