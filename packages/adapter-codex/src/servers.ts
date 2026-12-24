import { once } from 'node:events';
import { createServer, type Server as HttpServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { callbackify } from 'node:util';

import { settleAll } from '@ascendo/adapter/settle';
import type { ToolServer } from '@ascendo/core/harness';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
	createMcpHandler,
	McpServer,
	ProtocolError,
	ProtocolErrorCode,
	type CallToolResult,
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

/** Codex reaches each MCP server over its own loopback port until its owner closes the supplied scope. */
export async function serveTools(
	resources: Pick<AsyncDisposableStack, 'use' | 'defer'>,
	servers: readonly ToolServer[],
) {
	const entries = await settleAll(
		servers.map(async server => {
			const config = await listen(resources, mcpServerOf.bind(null, server));
			return [server.id, config] as const;
		}),
	);

	return Object.fromEntries(entries);
}

export async function listen(
	resources: Pick<AsyncDisposableStack, 'use' | 'defer'>,
	create: () => McpServer,
) {
	const handler = createMcpHandler(create);
	resources.defer(async () => {
		await handler.close();
	});

	const handle = callbackify(toNodeHandler(handler));
	const listener = createServer((request, response) => {
		const { method, url, headers } = request;
		if (typeof method === 'undefined' || typeof url === 'undefined') {
			response.writeHead(400).end();
			return;
		}

		const message = {
			method,
			url,
			headers,
			[Symbol.asyncIterator]: () => request[Symbol.asyncIterator](),
		};

		handle(message, response, onComplete.bind(null, response));
	});

	listener.listen(0, '127.0.0.1');
	await once(listener, 'listening');

	resources.use(listener);
	resources.defer(() => {
		listener.closeAllConnections();
	});

	return {
		url: `http://127.0.0.1:${portOf(listener)}/`,
		default_tools_approval_mode: 'approve',
	};
}

function onComplete(response: ServerResponse, error: Error | null) {
	if (Error.isError(error)) response.destroy(error);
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
	const capabilities =
		typeof resources === 'undefined' ? { tools: {} } : { tools: {}, resources: {} };
	const mcp = new McpServer({ name: id, version: '0.0.0' }, { capabilities });
	mcp.server.setRequestHandler('tools/list', () => ({
		tools: tools satisfies Tool[],
	}));
	mcp.server.setRequestHandler(
		'tools/call',
		async ({ params: { _meta: meta, name, arguments: input } }) => {
			const { callId: id, threadId: thread } = meta ?? {};
			const args = input ?? {};
			const response =
				typeof id === 'string' && typeof thread === 'string'
					? await call(name, args, { toolUseId: id, threadId: thread })
					: await call(name, args);
			return response satisfies CallToolResult;
		},
	);
	if (typeof resources !== 'undefined') {
		mcp.server.setRequestHandler('resources/list', () => ({
			resources: resources.resources,
		}));
		mcp.server.setRequestHandler('resources/templates/list', () => ({
			resourceTemplates: resources.templates,
		}));
		mcp.server.setRequestHandler('resources/read', async ({ params: { uri } }) => {
			const content = await resources.read(uri);
			if (typeof content === 'undefined') throw new ResourceNotFoundError(uri);
			return { contents: [content] };
		});
	}
	return mcp;
}
