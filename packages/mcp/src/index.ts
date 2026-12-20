import { cwd, stderr } from 'node:process';

import manifest from '@ascendo/mcp/package.json' with { type: 'json' };
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { registerPins } from './pin.ts';
import { registerReports } from './report.ts';
import { TaskServer } from './run.ts';
import { registerSuite } from './suite.ts';

/** Serve one connection until the client closes standard input. */
export function serve() {
	const root = cwd();
	const identity = { name: 'ascendo', version: manifest.version };
	serveStdio(
		({ era }) => {
			const server =
				era === 'modern' ? new TaskServer(identity, root) : new McpServer(identity);
			registerSuite(server, root);
			registerPins(server, root);
			registerReports(server, root);
			return server;
		},
		{
			onerror({ message }) {
				stderr.write(`${message}\n`);
			},
		},
	);
}
