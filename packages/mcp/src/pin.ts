import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { toolResult } from './error.ts';

const harness = z
	.string()
	.min(1)
	.describe('Configured Harness ID from the Suite or a `run_suite` report.');
const snapshot = {
	report: z.string().describe('Full report ID.'),
	startedAt: z.iso.datetime().describe('Start time of the Invocation in UTC.'),
};

export function registerPins(server: McpServer, root: string) {
	server.registerTool(
		'list_pins',
		{
			description:
				'Inspect retained Pins without changing the selection. Pass a reviewed `report` ID to `set_pin` for the same Harness. To show a retained Pin to the user, pass its `report` ID to `open_report` when the server offers it.',
			inputSchema: z.strictObject({ harness }),
			outputSchema: z.strictObject({
				pins: z
					.array(
						z
							.strictObject({
								...snapshot,
								current: z
									.boolean()
									.describe('Whether this Pin is selected for comparisons.'),
							})
							.describe(
								'When `current` is true, `report` identifies the active comparison reference.',
							),
					)
					.describe('Retained Pins in chronological order.'),
			}),
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		async ({ harness }) => {
			const { listPins } = await import('@ascendo/runner/pin');
			const pins = await toolResult(listPins(root, harness));
			return {
				structuredContent: { pins },
				content: [
					{ type: 'text', text: `Retained Pins for \`${harness}\`: ${pins.length}.` },
				],
			};
		},
	);

	server.registerTool(
		'set_pin',
		{
			description:
				'Change the comparison reference only with authorization. Restore a retained Pin or promote a reviewed, uninterrupted `full` report covering the whole Suite. Use `list_pins` to verify the selection.',
			inputSchema: z
				.strictObject({
					harness,
					id: z
						.string()
						.min(1)
						.optional()
						.describe(
							'Report ID or unique hexadecimal prefix. Omit to select the latest eligible local report by start time. Specify an ID to resolve ties.',
						),
				})
				.describe(
					'Resolve `id` within `harness`. A retained Pin takes precedence over a local report with the same ID.',
				),
			outputSchema: z
				.strictObject({
					...snapshot,
					file: z.string().describe('Path of the selected Pin snapshot.'),
					versions: z
						.strictObject({
							run: z
								.array(z.string())
								.describe('Harness versions used for Sessions.'),
							judge: z.array(z.string()).describe('Harness versions used for Votes.'),
						})
						.describe(
							'Multiple entries within either list indicate mixed versions for that activity.',
						),
				})
				.describe(
					'`file` contains the retained snapshot for `report`. `startedAt` records when that Invocation began.',
				),
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ harness, id }) => {
			const { setPin } = await import('@ascendo/runner/pin');
			const selection = { root, harness };
			const { pin, file, versions } = await toolResult(
				setPin(typeof id === 'undefined' ? selection : { ...selection, prefix: id }),
			);
			const text = [`Selected report \`${pin.report}\` for \`${harness}\`.`];
			if (versions.run.length > 1) {
				text.push(`Mixed Session versions: \`${versions.run.join('`, `')}\`.`);
			}
			if (versions.judge.length > 1) {
				text.push(`Mixed Vote versions: \`${versions.judge.join('`, `')}\`.`);
			}
			return {
				structuredContent: { report: pin.report, startedAt: pin.startedAt, file, versions },
				content: [{ type: 'text', text: text.join('\n') }],
			};
		},
	);
}
