import { AscendoError } from '@ascendo/core';
import { REPORT_SECTIONS, type ReportSection } from '@ascendo/reporter/sections';
import type { ReportDocument } from '@ascendo/runner/report';
import {
	type ListResourcesCallback,
	type McpServer,
	type Resource,
	ResourceNotFoundError,
	ResourceTemplate,
	UriTemplate,
} from '@modelcontextprotocol/server';

import { REPORT_ID, REPORT_TEMPLATE } from './address.ts';
import { registerApp, type LoadRenderer } from './app/index.ts';
import { registerOpenReport } from './open/index.ts';

export { APP_URI, type LoadRenderer } from './app/index.ts';
export const JSON_REPORT = {
	name: 'report',
	extension: 'json',
	mimeType: 'application/json',
	uri: new UriTemplate(`${REPORT_TEMPLATE}.json`),
};
export const HTML_REPORT = {
	name: 'report-html',
	extension: 'html',
	mimeType: 'text/html',
	uri: new UriTemplate(`${REPORT_TEMPLATE}.html`),
};

export function registerReports(server: McpServer, root: string, loadRenderer?: LoadRenderer) {
	server.server.registerCapabilities({ resources: { listChanged: false } });
	const formats = [JSON_REPORT];

	// The SDK combines template listings. Discover every format in one directory scan.
	register(
		JSON_REPORT.name,
		JSON_REPORT.uri,
		JSON_REPORT.mimeType,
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
	if (typeof loadRenderer !== 'undefined') {
		formats.push(HTML_REPORT);
		const load = loadRenderer;
		registerApp(server, load);
		registerOpenReport(server, root, { json: JSON_REPORT.uri, html: HTML_REPORT.uri });
		registerHtml(HTML_REPORT.name, HTML_REPORT.uri);
		for (const section of REPORT_SECTIONS) {
			registerHtml(
				`report-${section.replaceAll('/', '-')}`,
				new UriTemplate(`${REPORT_TEMPLATE}/${section}`),
				section,
			);
		}

		function registerHtml(name: string, uri: UriTemplate, section?: ReportSection) {
			register(name, uri, HTML_REPORT.mimeType, async ({ report }, signal) => {
				const renderer = await load();
				signal.throwIfAborted();
				return typeof section === 'undefined'
					? renderer.renderStandalone(report)
					: renderer.renderSection(report, section);
			});
		}
	}

	function register(
		name: string,
		uri: UriTemplate,
		mimeType: string,
		render: (document: ReportDocument, signal: AbortSignal) => string | Promise<string>,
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

				signal.throwIfAborted();
				const text = await render(document, signal);
				return { contents: [{ uri: href, mimeType, text }] };
			},
		);
	}
}
