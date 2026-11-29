import type { ToolServer } from './tools.ts';

export interface HttpEndpoint {
	readonly type: 'http';
	/** A Streamable HTTP endpoint. */
	readonly url: string;
}

export interface StdioEndpoint {
	readonly type: 'stdio';
	readonly command: string;
	readonly args: readonly string[];
}

export type McpEndpoint = HttpEndpoint | StdioEndpoint;

/** A tool server that another process reaches at `endpoint`. */
export interface HostedServer {
	readonly id: string;
	readonly endpoint: McpEndpoint;
}

/** The servers of one session, which stop when the session disposes them. */
export interface HostedServers extends AsyncDisposable {
	readonly servers: readonly HostedServer[];
}

/** Serves tool servers to a harness that runs in another process, such as `MCP` from `@ascendo/mcp`. */
export interface McpHost {
	readonly serve: (servers: readonly ToolServer[], signal: AbortSignal) => Promise<HostedServers>;
}
