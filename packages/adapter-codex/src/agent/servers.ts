import { once } from 'node:events';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { mcpContentOf, mcpResourceOf, mcpResultOf, mcpToolOf } from '@ascendo/adapter/mcp';
import type { ToolServer } from '@ascendo/core/harness';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
	createMcpHandler,
	McpServer,
	ProtocolError,
	ProtocolErrorCode,
	type CallToolResult,
	type McpHttpHandler,
	type Tool,
} from '@modelcontextprotocol/server';

class ResourceNotFoundError extends ProtocolError {
	override readonly name = 'ResourceNotFoundError';
	readonly uri: string;

	constructor(uri: string) {
		super(ProtocolErrorCode.InvalidParams, `Resource \`${uri}\` not found.`, { uri });
		this.uri = uri;
	}
}

/** A tool server of a session on a loopback port of its own. */
interface Listening {
	readonly id: string;
	readonly listener: HttpServer;
	readonly handler: McpHttpHandler;
}

/**
 * The tool servers of one session over Streamable HTTP. Codex runs in another process and reaches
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

	/**
	 * The `mcp_servers` config of Codex. Each call is approved the way a user approves a server it
	 * installed.
	 */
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
	// oxlint-disable-next-line typescript/no-misused-promises, typescript/strict-void-return -- its promise never rejects because the adapter answers its own failures with 500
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
 * The handlers of the underlying server. Each tool server already gives the JSON Schemas of its
 * tools, which `registerTool` would validate again.
 */
function mcpServerOf({ id, tools, call, resources }: ToolServer) {
	const listing = tools.map(tool => mcpToolOf(tool) satisfies Tool);
	const capabilities =
		typeof resources === 'undefined' ? { tools: {} } : { tools: {}, resources: {} };
	const mcp = new McpServer({ name: id, version: '0.0.0' }, { capabilities });
	mcp.server.setRequestHandler('tools/list', () => ({ tools: listing }));
	mcp.server.setRequestHandler(
		'tools/call',
		async ({ params: { _meta: meta, name, arguments: input } }) => {
			const id = meta?.callId;
			const thread = meta?.threadId;
			const args = input ?? {};
			const response =
				typeof id === 'string' && typeof thread === 'string'
					? await call(name, args, { toolUseId: id, threadId: thread })
					: await call(name, args);
			return mcpResultOf(response) satisfies CallToolResult;
		},
	);
	if (typeof resources !== 'undefined') {
		mcp.server.setRequestHandler('resources/list', () => ({
			resources: resources.resources.map(mcpResourceOf),
		}));
		mcp.server.setRequestHandler('resources/templates/list', () => ({
			resourceTemplates: resources.templates.map(mcpResourceOf),
		}));
		mcp.server.setRequestHandler('resources/read', async ({ params: { uri } }) => {
			const content = await resources.read(uri);
			if (typeof content === 'undefined') throw new ResourceNotFoundError(uri);
			return { contents: [mcpContentOf(content)] };
		});
	}
	return mcp;
}
