import { cwd, stderr } from 'node:process';

import manifest from '@ascendo/mcp/package.json' with { type: 'json' };
import { McpServer, type UriTemplate } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { registerPins } from './pin.ts';
import { htmlReport, registerReports, type RenderHtml } from './report.ts';
import { TaskServer } from './run.ts';
import { registerSuite } from './suite.ts';

/** Serve one connection until the client closes standard input. */
export function serve(renderHtml?: RenderHtml) {
	const root = cwd();
	const identity = { name: 'ascendo', version: manifest.version };
	serveStdio(
		({ era }) => {
			let html: UriTemplate | undefined;
			if (typeof renderHtml !== 'undefined') html = htmlReport.uri;

			const server =
				era === 'modern' ? new TaskServer(identity, root, html) : new McpServer(identity);
			registerSuite(server, root);
			registerPins(server, root);
			registerReports(server, root, renderHtml);
			return server;
		},
		{
			onerror({ message }) {
				stderr.write(`${message}\n`);
			},
		},
	);
}
