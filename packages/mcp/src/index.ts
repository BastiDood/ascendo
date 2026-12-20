import { cwd, stderr } from 'node:process';

import manifest from '@ascendo/mcp/package.json' with { type: 'json' };
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { registerPins } from './pin.ts';
import { registerSuite } from './suite.ts';

/** Serve one connection until the client closes standard input. */
export function serve() {
	const root = cwd();
	serveStdio(
		() => {
			const server = new McpServer({ name: 'ascendo', version: manifest.version });
			registerSuite(server, root);
			registerPins(server, root);
			return server;
		},
		{
			onerror({ message }) {
				stderr.write(`${message}\n`);
			},
		},
	);
}
