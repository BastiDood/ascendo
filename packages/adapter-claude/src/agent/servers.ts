import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { mcpResultOf, mcpToolOf, type ToolServer } from '@ascendo/core/adapter';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
	CallToolRequestSchema,
	ListToolsRequestSchema,
	type CallToolResult,
	type Tool,
} from '@modelcontextprotocol/sdk/types.js';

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

function exposeServer({ id, tools, call }: ToolServer) {
	const listing = tools.map(tool => mcpToolOf(tool) satisfies Tool);
	const mcp = new McpServer({ name: id, version: '0.0.0' }, { capabilities: { tools: {} } });
	mcp.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listing }));
	mcp.server.setRequestHandler(
		CallToolRequestSchema,
		async ({ params }) =>
			mcpResultOf(await call(params.name, params.arguments ?? {})) satisfies CallToolResult,
	);

	return { type: 'sdk', name: id, instance: mcp } satisfies McpSdkServerConfigWithInstance;
}
