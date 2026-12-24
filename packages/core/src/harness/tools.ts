import type { JsonValue, WritableDeep } from 'type-fest';

import type { ResponseContent } from '#contract/mcp.ts';
import type { ToolMetadata } from '#contract/tool.ts';

import type { ResourceServer } from './resources.ts';

/** A JSON Schema of a tool input or output; MCP requires an object schema. */
export interface ObjectSchema {
	readonly type: 'object';
	readonly [keyword: string]: JsonValue;
}

/** A tool as `tools/list` advertises it. */
export interface ToolDefinition extends ToolMetadata {
	readonly name: string;
	readonly inputSchema: ObjectSchema;
	readonly outputSchema?: ObjectSchema;
}

/** The result of `tools/call`. */
export interface ToolResponse {
	readonly content: readonly ResponseContent[];
	readonly structuredContent?: Readonly<Record<string, JsonValue>>;
	readonly isError?: true;
}

/** The final snapshot of one connected Fake Server. */
export interface JudgeDatabase {
	readonly definition: readonly string[];
	readonly query: (sql: string) => Promise<string>;
}

/** The Runner records Fake Server calls before validating their arguments. */
export interface ToolServer {
	readonly id: string;
	/** MCP SDKs require mutable arrays. Treat the shared listing as read-only. */
	readonly tools: WritableDeep<ToolDefinition[]>;
	readonly resources?: ResourceServer;
	/** The arguments come from the agent as they are. The tool validates them. */
	readonly call: (
		tool: string,
		args: unknown,
		origin?: { readonly toolUseId: string; readonly threadId?: string },
	) => Promise<WritableDeep<ToolResponse>>;
}
