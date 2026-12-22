import { resolve } from 'node:path';

import type { CleanOptions } from '@ascendo/runner/clean/inlined';
import type { SHARES } from '@ascendo/runner/sync';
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
				'Get authorization before deleting artifacts across the entire project. Name what the User loses. Wait for active Sessions to stop. Pins survive every cleanup. Git history keeps what was committed.',
			inputSchema: z.strictObject({
				target: z
					.discriminatedUnion('kind', [
						z
							.strictObject({ kind: z.literal('logs') })
							.describe(
								'Raw logs, reports, and HTML pages. No Run is lost. Old reports can no longer become Pins.',
							),
						z
							.strictObject({ kind: z.literal('unused'), ...paths })
							.describe(
								'Sessions that the current Suite cannot use. Another branch can still need them. Executes trusted Suite code.',
							),
						z
							.strictObject({ kind: z.literal('superseded'), ...paths })
							.describe(
								'Also Sessions from before the last edits. Reverting an edit then pays for them again. Executes trusted Suite code.',
							),
						z
							.strictObject({ kind: z.literal('transcripts') })
							.describe(
								'Everything that agents, Tools, and Graders wrote. All scores stay reusable. Editing a Grader then needs new agent Sessions.',
							),
					])
					.describe('What to delete, from safe to costly.'),
			}),
			outputSchema: z.strictObject({
				sessions: z.int().nonnegative().describe('Deleted Session count.'),
				bytes: z.int().nonnegative().describe('Freed bytes.'),
			}),
			annotations: { readOnlyHint: false, destructiveHint: true },
		},
		async ({ target }) => {
			const { clean } = await import('@ascendo/runner/clean/isolated');
			const structuredContent = await clean(cleaningOf(root, target));
			return {
				structuredContent,
				content: [
					{
						type: 'text',
						text: `Freed ${structuredContent.bytes} bytes and deleted ${structuredContent.sessions} Sessions. Pins retained.`,
					},
				],
			};
		},
	);

	server.registerTool(
		'sync_suite',
		{
			description:
				'Regenerate types after adding, removing, or renaming Fake Servers or Tools. Overwrites generated declarations, `.ascendo/.gitignore`, and `.ascendo/.gitattributes` without executing Suite code.',
			inputSchema: z.strictObject({
				suite: paths.suite,
				share: z
					.enum(['pins', 'results', 'transcripts'] satisfies typeof SHARES)
					.default('transcripts')
					.describe(
						'Which files of `.ascendo/` to commit. `pins` keeps only the Pins. `results` adds what reuse and Verdicts need without any quoted text. `transcripts` adds the evidence of each Session. Pass the value of `--share` in the `prepare` script of the project.',
					),
			}),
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
		async ({ suite, ...options }) => {
			const { sync } = await import('@ascendo/runner/sync');
			const structuredContent = await toolResult(
				sync({ root, suite: resolve(root, suite), ...options }),
			);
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

interface LocalTarget {
	readonly kind: 'logs' | 'transcripts';
}

interface SessionTarget {
	readonly kind: 'unused' | 'superseded';
	readonly suite: string;
	readonly marketplace: string;
}

function cleaningOf(root: string, target: LocalTarget | SessionTarget): CleanOptions {
	switch (target.kind) {
		case 'logs':
		case 'transcripts':
			return { kind: target.kind, root };
		case 'unused':
		case 'superseded':
			return {
				kind: target.kind,
				root,
				suite: resolve(root, target.suite),
				source: resolve(root, target.marketplace),
			};
	}
}
