import type { WritableDeep } from 'type-fest';

import type { Annotations, Icon } from '#contract/mcp.ts';
import type { ReadResourceContent, ResourceMetadata } from '#contract/resources.ts';

import type { ToolDefinition, ToolResponse } from './tools.ts';

/**
 * A copy of a tool with mutable arrays as the MCP SDKs type it. An adapter checks the copy against
 * the `Tool` of its SDK so that a drift of the two shapes fails the build.
 */
export function mcpToolOf({ icons, ...tool }: ToolDefinition) {
	return typeof icons === 'undefined'
		? tool
		: { ...tool, icons: icons.map(icon => copyIcon(icon)) };
}

/** A copy of a tool response with a mutable `content` as the MCP SDKs type it. */
export function mcpResultOf({ content, ...response }: ToolResponse) {
	return { ...response, content: [...content] };
}

interface ListingFields {
	icons?: WritableDeep<Icon>[];
	annotations?: WritableDeep<Annotations>;
}

/** Copy nested JSON and give the SDK mutable arrays for the fields that it declares. */
export function mcpResourceOf<Value extends ResourceMetadata>({
	icons,
	annotations,
	...value
}: Value) {
	const { _meta: meta } = value;
	if (typeof meta !== 'undefined') Object.assign(value, { _meta: structuredClone(meta) });

	const fields: ListingFields = {};
	if (typeof icons !== 'undefined') {
		fields.icons = icons.map(icon => copyIcon(icon));
	}
	if (typeof annotations !== 'undefined') {
		const { audience, ...rest } = annotations;
		fields.annotations =
			typeof audience === 'undefined' ? rest : { ...rest, audience: [...audience] };
	}
	return Object.assign(value, fields);
}

function copyIcon({ sizes, ...icon }: Icon) {
	return typeof sizes === 'undefined' ? icon : { ...icon, sizes: [...sizes] };
}

/** Text and base64 are immutable. Only nested metadata needs a deep copy. */
export function mcpContentOf(content: ReadResourceContent) {
	const { _meta: meta } = content;
	return typeof meta === 'undefined'
		? { ...content }
		: { ...content, _meta: structuredClone(meta) };
}
