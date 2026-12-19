import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { mcpContentOf, mcpResourceOf, mcpResultOf, mcpToolOf } from '@ascendo/adapter/mcp';
import type { ToolServer } from '@ascendo/core/harness';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
	CallToolRequestSchema,
	ListResourcesRequestSchema,
	ListResourceTemplatesRequestSchema,
	ListToolsRequestSchema,
	McpError,
	ReadResourceRequestSchema,
	type CallToolResult,
	type Tool,
} from '@modelcontextprotocol/sdk/types.js';

class ResourceNotFoundError extends McpError {
	override readonly name = 'ResourceNotFoundError';
	readonly uri: string;

	constructor(uri: string) {
		// MCP reserves -32002 for a resource that does not exist.
		super(-32_002, `Resource \`${uri}\` not found.`, { uri });
		this.uri = uri;
	}
}

/** The tool servers of one session as in-process MCP servers, which close with the session. */
export class ExposedServers implements AsyncDisposable {
	readonly configs: Readonly<Record<string, McpSdkServerConfigWithInstance>>;
	readonly #open = new AsyncDisposableStack();

	constructor(servers: readonly ToolServer[]) {
		this.configs = Object.fromEntries(
			servers.map(server => {
				const config = exposeServer(server);
				this.#open.defer(async () => {
					await config.instance.close();
				});
				return [server.id, config] as const;
			}),
		);
	}

	async [Symbol.asyncDispose]() {
		await this.#open.disposeAsync();
	}
}

function exposeServer({ id, tools, call, resources }: ToolServer) {
	const listing = tools.map(tool => mcpToolOf(tool) satisfies Tool);
	const capabilities =
		typeof resources === 'undefined' ? { tools: {} } : { tools: {}, resources: {} };
	const mcp = new McpServer({ name: id, version: '0.0.0' }, { capabilities });
	mcp.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listing }));
	mcp.server.setRequestHandler(
		CallToolRequestSchema,
		async ({ params: { _meta: meta, name, arguments: input } }) => {
			const id = meta?.['claudecode/toolUseId'];
			const args = input ?? {};
			const response =
				typeof id === 'string'
					? await call(name, args, { toolUseId: id })
					: await call(name, args);
			return mcpResultOf(response) satisfies CallToolResult;
		},
	);
	if (typeof resources !== 'undefined') {
		mcp.server.setRequestHandler(ListResourcesRequestSchema, () => ({
			resources: resources.resources.map(mcpResourceOf),
		}));
		mcp.server.setRequestHandler(ListResourceTemplatesRequestSchema, () => ({
			resourceTemplates: resources.templates.map(mcpResourceOf),
		}));
		mcp.server.setRequestHandler(ReadResourceRequestSchema, async ({ params: { uri } }) => {
			const content = await resources.read(uri);
			if (typeof content === 'undefined') throw new ResourceNotFoundError(uri);
			return { contents: [mcpContentOf(content)] };
		});
	}

	return { type: 'sdk', name: id, instance: mcp } satisfies McpSdkServerConfigWithInstance;
}
