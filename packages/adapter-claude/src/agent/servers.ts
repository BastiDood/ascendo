import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import type { Icon } from '@ascendo/core';
import type { ToolDefinition, ToolResponse, ToolServer } from '@ascendo/core/adapter';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
	CallToolRequestSchema,
	ListToolsRequestSchema,
	type CallToolResult,
	type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import type { Writable } from 'type-fest';

type McpIcon = NonNullable<Tool['icons']>[number];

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
	const listing = tools.map(tool => toMcpTool(tool));
	const mcp = new McpServer({ name: id, version: '0.0.0' }, { capabilities: { tools: {} } });
	mcp.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listing }));
	mcp.server.setRequestHandler(CallToolRequestSchema, async ({ params }) =>
		toMcpResult(await call(params.name, params.arguments ?? {})),
	);

	return { type: 'sdk', name: id, instance: mcp } satisfies McpSdkServerConfigWithInstance;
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
