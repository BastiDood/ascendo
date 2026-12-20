import { cwd, stderr } from 'node:process';

import manifest from '@ascendo/mcp/package.json' with { type: 'json' };
import { McpServer, type UriTemplate } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { registerPins } from './pin.ts';
import { HTML_REPORT, registerReports, type LoadRenderer } from './report/index.ts';
import { TaskServer } from './run.ts';
import { registerSuite } from './suite.ts';

/** Serve one connection until the client closes standard input. */
export function serve(loadRenderer?: LoadRenderer) {
	const root = cwd();
	const identity = { name: 'ascendo', version: manifest.version };
	serveStdio(
		({ era }) => {
			let html: UriTemplate | undefined;
			if (typeof loadRenderer !== 'undefined') html = HTML_REPORT.uri;

			const server =
				era === 'modern' ? new TaskServer(identity, root, html) : new McpServer(identity);
			registerSuite(server, root);
			registerPins(server, root);
			registerReports(server, root, loadRenderer);
			return server;
		},
		{
			onerror({ message }) {
				stderr.write(`${message}\n`);
			},
		},
	);
}
