import { AscendoError } from '@ascendo/core';
import type { ReportDocument } from '@ascendo/runner/report';
import {
	type ListResourcesCallback,
	type McpServer,
	type Resource,
	ResourceNotFoundError,
	ResourceTemplate,
	UriTemplate,
} from '@modelcontextprotocol/server';

const REPORT_ID = /^[a-f0-9]{32}$/v;
export const jsonReport = {
	name: 'report',
	extension: 'json',
	mimeType: 'application/json',
	uri: new UriTemplate('ascendo://reports/{harness}/{id}.json'),
};
export const htmlReport = {
	name: 'report-html',
	extension: 'html',
	mimeType: 'text/html',
	uri: new UriTemplate('ascendo://reports/{harness}/{id}.html'),
};

export type RenderHtml = (report: ReportDocument['report']) => Promise<string>;

export function registerReports(server: McpServer, root: string, renderHtml?: RenderHtml) {
	server.server.registerCapabilities({ resources: { listChanged: false } });
	const formats = [jsonReport];

	// The SDK combines template listings. Discover every format in one directory scan.
	register(
		jsonReport,
		({ text }) => text,
		async ({ mcpReq: { signal } }) => {
			const { listReportIds } = await import('@ascendo/runner/report');
			const reports = await listReportIds(root, signal);
			const resources: Resource[] = [];
			for (const report of reports) {
				for (const { uri, extension, mimeType } of formats) {
					resources.push({
						uri: uri.expand(report),
						name: `${report.harness}/${report.id}.${extension}`,
						mimeType,
					});
				}
			}
			return { resources };
		},
	);
	if (typeof renderHtml !== 'undefined') {
		formats.push(htmlReport);
		register(htmlReport, async ({ report }) => await renderHtml(report));
	}

	function register(
		{ name, uri, mimeType }: typeof jsonReport,
		render: (document: ReportDocument) => string | Promise<string>,
		list?: ListResourcesCallback,
	) {
		const template = new ResourceTemplate(uri, { list });
		server.registerResource(
			name,
			template,
			{ mimeType },
			async ({ href }, { harness, id }, { mcpReq: { signal } }) => {
				if (typeof harness !== 'string' || typeof id !== 'string' || !REPORT_ID.test(id)) {
					throw new ResourceNotFoundError(href);
				}

				const { readReport } = await import('@ascendo/runner/report');
				let document: ReportDocument;
				try {
					document = await readReport({ root, harness, id, signal });
				} catch (error) {
					if (!(error instanceof AscendoError)) throw error;

					// The SDK constructor accepts no ErrorOptions. Keep the cause out of protocol data.
					const missing = new ResourceNotFoundError(href);
					Object.defineProperty(missing, 'cause', { value: error });
					throw missing;
				}

				const text = await render(document);
				return { contents: [{ uri: href, mimeType, text }] };
			},
		);
	}
}
