import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { toolResult } from './error.ts';

const harness = z.string().min(1).describe('Harness ID.');
const snapshot = {
	report: z.string().describe('Full report ID.'),
	startedAt: z.iso.datetime().describe('Start time of the Invocation in UTC.'),
};

export function registerPins(server: McpServer, root: string) {
	server.registerTool(
		'list_pins',
		{
			description:
				'List retained Pins for a Harness in chronological order. The selected Pin has `current` set to `true`.',
			inputSchema: z.strictObject({ harness }),
			outputSchema: z.strictObject({
				pins: z.array(z.strictObject({ ...snapshot, current: z.boolean() })),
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
				'Set the current Pin for a Harness. Omit `id` to pin the latest eligible local `full` report.',
			inputSchema: z.strictObject({
				harness,
				id: z
					.string()
					.min(1)
					.optional()
					.describe(
						'Report ID or unique hexadecimal prefix of a retained Pin or eligible local report.',
					),
			}),
			outputSchema: z.strictObject({
				...snapshot,
				file: z.string().describe('Path of the selected Pin snapshot.'),
				versions: z.strictObject({ run: z.array(z.string()), judge: z.array(z.string()) }),
			}),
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
