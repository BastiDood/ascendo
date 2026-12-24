import type { McpUiToolMeta } from '@modelcontextprotocol/ext-apps';
import type { McpServer, UriTemplate } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { toolResult } from '#error.ts';
import { APP_URI } from '#report/app/index.ts';
import { PAGE_META, type LoadRenderer } from '#report/page.ts';

import { defaultReport, type DefaultReport } from './select.ts';

const OpenInput = z.strictObject({
	harness: z
		.string()
		.min(1)
		.describe('Harness ID of the report. `resources/list` names the Harnesses with reports.'),
	id: z
		.string()
		.min(1)
		.exactOptional()
		.describe(
			'Report ID or unique hexadecimal prefix. Omit to show the current Pin of the Harness or its newest local report without one.',
		),
});

type OpenOutput = z.infer<typeof OpenOutput>;
const OpenOutput = z.strictObject({
	harness: z.string().describe('Harness ID.'),
	id: z.string().describe('Full report ID.'),
	json: z.string().describe('Read this URI with `resources/read` for the full JSON report.'),
	html: z.string().describe('Standalone HTML Resource URI.'),
	pinned: z.boolean().describe('Whether this report is the current Pin of its Harness.'),
});

interface ReportUris {
	readonly json: UriTemplate;
	readonly html: UriTemplate;
}

/** Show one saved report in the report App without starting an evaluation. */
export function registerOpenReport(
	server: McpServer,
	root: string,
	uris: ReportUris,
	loadRenderer: LoadRenderer,
) {
	server.registerTool(
		'open_report',
		{
			title: 'Open Report',
			description:
				'Show one saved evaluation report to the user in the interactive report App without starting Sessions. Use it when the user asks to see, show, or open a report or a Pin. Read the JSON Resource instead to analyze a report yourself.',
			inputSchema: OpenInput,
			outputSchema: OpenOutput,
			annotations: { readOnlyHint: true, openWorldHint: false },
			_meta: { ui: { resourceUri: APP_URI } satisfies McpUiToolMeta },
		},
		async ({ harness, id }, { mcpReq: { signal } }) => {
			const [{ listReports, readReport }, { listPins }, renderer] = await Promise.all([
				import('@ascendo/runner/report'),
				import('@ascendo/runner/pin'),
				loadRenderer(),
			]);
			const [pins, files] = await toolResult(
				Promise.all([
					listPins(root, harness),
					typeof id === 'undefined' ? listReports(root, harness, signal) : [],
				]),
			);
			const current = pins.find(({ current }) => current);
			const pin = typeof current === 'undefined' ? current : current.report;
			const selected: DefaultReport =
				typeof id === 'undefined'
					? defaultReport(
							harness,
							files.values().map(({ id }) => id),
							pin,
						)
					: { id };

			const { report } = await toolResult(
				readReport({ root, harness, id: selected.id, signal }),
			);
			const page = renderer.renderBody(report);
			signal.throwIfAborted();

			const pinned = report.id === pin;
			const text = [
				`Showing report \`${report.id}\` of \`${harness}\`${pinned ? ' (current Pin)' : ''}.`,
			];
			if (typeof selected.missingPin !== 'undefined') {
				text.push(
					`The current Pin \`${selected.missingPin}\` of \`${harness}\` has no local report. Showing the newest local report instead.`,
				);
			}

			const address = { harness, id: report.id };
			const structuredContent: OpenOutput = {
				harness,
				id: report.id,
				json: uris.json.expand(address),
				html: uris.html.expand(address),
				pinned,
			};
			return {
				structuredContent,
				content: [{ type: 'text', text: text.join('\n') }],
				_meta: { [PAGE_META]: page },
			};
		},
	);
}
