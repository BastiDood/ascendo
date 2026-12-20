import { stderr } from 'node:process';

import manifest from '@ascendo/mcp/package.json' with { type: 'json' };
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';

/** Serve one connection until the client closes standard input. */
export function serve() {
	serveStdio(() => new McpServer({ name: 'ascendo', version: manifest.version }), {
		onerror({ message }) {
			stderr.write(`${message}\n`);
		},
	});
}
