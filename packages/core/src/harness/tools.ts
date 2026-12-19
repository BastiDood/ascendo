import type { JsonValue } from 'type-fest';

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

export interface TextContent {
	readonly type: 'text';
	readonly text: string;
}

export interface ImageContent {
	readonly type: 'image';
	readonly data: string;
	readonly mimeType: string;
}

export interface AudioContent {
	readonly type: 'audio';
	readonly data: string;
	readonly mimeType: string;
}

export interface ResourceContent {
	readonly type: 'resource';
	readonly resource: {
		readonly uri: string;
		readonly mimeType: string;
		readonly blob: string;
	};
}

export interface LinkContent {
	readonly type: 'resource_link';
	readonly uri: string;
	readonly name: string;
	readonly mimeType?: string;
	readonly description?: string;
}

export type ResponseContent =
	| TextContent
	| ImageContent
	| AudioContent
	| ResourceContent
	| LinkContent;

/** The result of `tools/call`. */
export interface ToolResponse {
	readonly content: readonly ResponseContent[];
	readonly structuredContent?: Readonly<Record<string, JsonValue>>;
	readonly isError?: true;
}

/**
 * A fake MCP server in MCP wire shapes. It records every call and validates every input and
 * structured result, so that a harness only exposes it over its own MCP transport.
 */
export interface ToolServer {
	readonly id: string;
	readonly tools: readonly ToolDefinition[];
	readonly resources?: ResourceServer;
	/** The arguments come from the agent as they are. The tool validates them. */
	readonly call: (
		tool: string,
		args: unknown,
		origin?: { readonly toolUseId: string; readonly threadId?: string },
	) => Promise<ToolResponse>;
}
