import { AscendoError } from '@ascendo/core';
import {
	type McpServer,
	ResourceNotFoundError,
	ResourceTemplate,
	UriTemplate,
} from '@modelcontextprotocol/server';

export const jsonReport = new UriTemplate('ascendo://reports/{harness}/{id}.json');
const REPORT_ID = /^[a-f0-9]{32}$/v;
const mimeType = 'application/json';

export function registerReports(server: McpServer, root: string) {
	server.server.registerCapabilities({ resources: { listChanged: false } });
	const template = new ResourceTemplate(jsonReport, {
		async list({ mcpReq: { signal } }) {
			const { listReportIds } = await import('@ascendo/runner/report');
			const reports = await listReportIds(root, signal);
			return {
				resources: reports.map(({ harness, id }) => ({
					uri: jsonReport.expand({ harness, id }),
					name: `${harness}/${id}.json`,
					mimeType,
				})),
			};
		},
	});
	server.registerResource(
		'report',
		template,
		{ mimeType },
		async ({ href }, { harness, id }, { mcpReq: { signal } }) => {
			if (typeof harness !== 'string' || typeof id !== 'string' || !REPORT_ID.test(id)) {
				throw new ResourceNotFoundError(href);
			}

			const { readReport } = await import('@ascendo/runner/report');
			try {
				const { text } = await readReport({ root, harness, id, signal });
				return { contents: [{ uri: href, mimeType, text }] };
			} catch (error) {
				throw error instanceof AscendoError ? new ResourceNotFoundError(href) : error;
			}
		},
	);
}
