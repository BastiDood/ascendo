import { once } from 'node:events';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { Icon } from '@ascendo/core';
import type { ToolDefinition, ToolResponse, ToolServer } from '@ascendo/core/adapter';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
	createMcpHandler,
	McpServer,
	type CallToolResult,
	type McpHttpHandler,
	type Tool,
} from '@modelcontextprotocol/server';
import type { Writable } from 'type-fest';

type McpIcon = NonNullable<Tool['icons']>[number];

/** A tool server of a session, on a loopback port of its own. */
interface Listening {
	readonly id: string;
	readonly listener: HttpServer;
	readonly handler: McpHttpHandler;
}

/**
 * The tool servers of one session over Streamable HTTP. Codex runs in another process, so it reaches
 * them at a URL. The tool servers and their databases stay in this process.
 */
export class ServedTools implements AsyncDisposable {
	readonly #listening: readonly Listening[];

	private constructor(listening: readonly Listening[]) {
		this.#listening = listening;
	}

	static async open(servers: readonly ToolServer[]) {
		return new ServedTools(
			await Promise.all(servers.map(async server => await listen(server))),
		);
	}

	/** The `mcp_servers` config of Codex. Each call is approved, as a user approves a server it installed. */
	get config() {
		return Object.fromEntries(
			this.#listening.map(({ id, listener }) => [
				id,
				{
					url: `http://127.0.0.1:${portOf(listener)}/`,
					default_tools_approval_mode: 'approve',
				},
			]),
		);
	}

	async [Symbol.asyncDispose]() {
		await Promise.all(
			this.#listening.map(async ({ listener, handler }) => {
				await handler.close();
				listener.closeAllConnections();
				listener.close();
				await once(listener, 'close');
			}),
		);
	}
}

async function listen(server: ToolServer) {
	const handler = createMcpHandler(() => mcpServerOf(server));
	const listener = createServer();
	// oxlint-disable-next-line typescript/no-misused-promises, typescript/strict-void-return -- the adapter answers its own failures with 500, so its promise never rejects
	listener.on('request', toNodeHandler(handler));
	listener.listen(0, '127.0.0.1');
	await once(listener, 'listening');
	return { id: server.id, listener, handler } satisfies Listening;
}

function portOf(listener: HttpServer) {
	// A listening server on a TCP port has an address of its own.
	const address: AddressInfo | string | null = listener.address();
	if (address === null || typeof address === 'string') {
		throw new TypeError('A tool server listens on no TCP port.');
	}
	return address.port;
}

/**
 * The handlers of the underlying server, because each tool server already gives the JSON Schemas of
 * its tools, which `registerTool` would validate again.
 */
function mcpServerOf({ id, tools, call }: ToolServer) {
	const listing = tools.map(tool => toMcpTool(tool));
	const mcp = new McpServer({ name: id, version: '0.0.0' }, { capabilities: { tools: {} } });
	mcp.server.setRequestHandler('tools/list', () => ({ tools: listing }));
	mcp.server.setRequestHandler('tools/call', async ({ params }) =>
		toMcpResult(await call(params.name, params.arguments ?? {})),
	);
	return mcp;
}

/** A copy in the mutable shapes of the MCP SDK, which also checks that the two shapes still agree. */
function toMcpTool({ icons, ...tool }: ToolDefinition) {
	const copy: Tool = { ...tool };
	if (typeof icons !== 'undefined') copy.icons = icons.map(icon => toMcpIcon(icon));
	return copy;
}

function toMcpIcon({ src, mimeType, sizes, theme }: Icon) {
	const icon: Writable<McpIcon> = { src };
	if (typeof mimeType !== 'undefined') icon.mimeType = mimeType;
	if (typeof sizes !== 'undefined') icon.sizes = [...sizes];
	if (typeof theme !== 'undefined') icon.theme = theme;
	return icon;
}

function toMcpResult({ content, ...response }: ToolResponse) {
	return { ...response, content: [...content] } satisfies CallToolResult;
}
