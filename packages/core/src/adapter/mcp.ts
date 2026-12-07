import type { ToolDefinition, ToolResponse } from './tools.ts';

/**
 * A copy of a tool with mutable arrays, as the MCP SDKs type it. An adapter checks the copy against
 * the `Tool` of its SDK so that a drift of the two shapes fails the build.
 */
export function mcpToolOf({ icons, ...tool }: ToolDefinition) {
	return typeof icons === 'undefined'
		? tool
		: {
				...tool,
				icons: icons.map(({ sizes, ...icon }) =>
					typeof sizes === 'undefined'
						? icon
						: Object.assign(icon, { sizes: [...sizes] }),
				),
			};
}

/** A copy of a tool response with a mutable `content`, as the MCP SDKs type it. */
export function mcpResultOf({ content, ...response }: ToolResponse) {
	return { ...response, content: [...content] };
}
