import { REPORT_SECTIONS } from '@ascendo/reporter/sections';
import type { McpUiToolMeta } from '@modelcontextprotocol/ext-apps';
import type { McpServer, UriTemplate } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { toolResult } from '#error.ts';
import { APP_URI } from '#report/app/index.ts';

import { selectReports } from './select.ts';

const OpenInput = z
	.strictObject({
		harness: z
			.string()
			.min(1)
			.exactOptional()
			.describe('Show only this Harness. Omit to show every Harness with local reports.'),
		id: z
			.string()
			.min(1)
			.exactOptional()
			.describe(
				'Report ID or unique hexadecimal prefix. The Harnesses of one Invocation share it. Omit to show the current Pin of each Harness or its newest local report without one.',
			),
		section: z
			.enum(REPORT_SECTIONS)
			.exactOptional()
			.describe('Report section to show first. Omit to start at the summary.'),
	})
	.describe('Every argument is optional. An empty object shows the current Pins.');

const OpenOutput = z
	.strictObject({
		reports: z
			.array(
				z.strictObject({
					harness: z.string().describe('Harness ID.'),
					id: z.string().describe('Full report ID.'),
					json: z
						.string()
						.describe('Read this URI with `resources/read` for the full JSON report.'),
					html: z.string().describe('Standalone HTML Resource URI.'),
					pinned: z
						.boolean()
						.describe('Whether this report is the current Pin of its Harness.'),
				}),
			)
			.describe('One report per Harness in the order the App lists them.'),
		section: z
			.enum(REPORT_SECTIONS)
			.exactOptional()
			.describe('Report section that the App shows first.'),
	})
	.describe('The App opens the first report unless the user saved another view.');
type OpenOutput = z.infer<typeof OpenOutput>;

interface ReportUris {
	readonly json: UriTemplate;
	readonly html: UriTemplate;
}

/** Show saved reports in the report App without starting an evaluation. */
export function registerOpenReport(server: McpServer, root: string, uris: ReportUris) {
	server.registerTool(
		'open_report',
		{
			title: 'Open Report',
			description:
				'Show saved evaluation reports to the user in the interactive report App without starting Sessions. Use it when the user asks to see, show, or open a report or a Pin. Read the JSON Resources instead to analyze a report yourself.',
			inputSchema: OpenInput,
			outputSchema: OpenOutput,
			annotations: { readOnlyHint: true, openWorldHint: false },
			_meta: {
				ui: {
					resourceUri: APP_URI,
					visibility: ['model', 'app'],
					entrypoints: [{ type: 'global' }, { type: 'thread' }],
				} satisfies McpUiToolMeta,
			},
		},
		async ({ harness: requested, id, section }, { mcpReq: { signal } }) => {
			const [{ listReportIds }, { listPins }] = await Promise.all([
				import('@ascendo/runner/report'),
				import('@ascendo/runner/pin'),
			]);
			// Newest first. An ID that names several files of one Harness is left out.
			const discovered = await toolResult(listReportIds(root, signal));
			const byHarness = Map.groupBy(discovered, ({ harness }) => harness);
			// Sort for a stable first report. Directory order differs across filesystems.
			const names =
				typeof requested === 'undefined' ? byHarness.keys().toArray().sort() : [requested];

			const catalog = await toolResult(
				Promise.all(
					Iterator.from(names).map(async harness => {
						const pins = await listPins(root, harness);
						const found = byHarness.get(harness);
						const ids = typeof found === 'undefined' ? [] : found.map(({ id }) => id);
						const current = pins.find(({ current }) => current);
						return typeof current === 'undefined'
							? { harness, ids }
							: { harness, ids, pin: current.report };
					}),
				),
			);
			signal.throwIfAborted();

			const { reports, missingPins } = selectReports(catalog, id?.toLowerCase());
			const text = reports.map(
				({ harness, id, pinned }) =>
					`Showing report \`${id}\` of \`${harness}\`${pinned ? ' (current Pin)' : ''}.`,
			);
			for (const { harness, report } of missingPins) {
				text.push(
					`The current Pin \`${report}\` of \`${harness}\` has no local report. Showing the newest local report instead.`,
				);
			}

			const structuredContent: OpenOutput = {
				reports: reports.map(({ harness, id, pinned }) => {
					const address = { harness, id };
					return {
						harness,
						id,
						json: uris.json.expand(address),
						html: uris.html.expand(address),
						pinned,
					};
				}),
			};
			if (typeof section !== 'undefined') structuredContent.section = section;
			return { structuredContent, content: [{ type: 'text', text: text.join('\n') }] };
		},
	);
}
