import type { CallResult } from '@ascendo/core';
import {
	type LinkContent,
	type ResponseContent,
	type ToolResponse,
	ERROR_TAG,
	STRUCTURED_TAG,
} from '@ascendo/core/harness';
import type { Writable, WritableDeep } from 'type-fest';

import type { JsonObject } from '#run/servers/metadata.ts';

import type { ReadBlock, ReadResult } from './files.ts';

export interface Converted {
	readonly response: WritableDeep<ToolResponse>;
	/** What graders see in `trace.calls`. */
	readonly recorded: CallResult<unknown>;
	/** The value of a `structured()` result. The output schema validates it. */
	readonly structured?: JsonObject;
}

export function convertResult(result: ReadResult): Converted {
	if (typeof result === 'string') return convertText(result);
	if (ERROR_TAG in result) return convertError(result[ERROR_TAG]);
	return STRUCTURED_TAG in result
		? convertStructured(result[STRUCTURED_TAG])
		: convertBlocks(result);
}

function convertText(text: string) {
	return {
		response: { content: [{ type: 'text', text }] },
		recorded: { type: 'text', text },
	} satisfies Converted;
}

function convertStructured(data: JsonObject) {
	return {
		response: {
			content: [{ type: 'text', text: JSON.stringify(data) }],
			structuredContent: data,
		},
		recorded: { type: 'structured', value: data },
		structured: data,
	} satisfies Converted;
}

export function convertError(message: string) {
	return {
		response: { content: [{ type: 'text', text: message }], isError: true },
		recorded: { type: 'error', text: message },
	} satisfies Converted;
}

function convertBlocks(blocks: readonly ReadBlock[]) {
	const content = blocks.map(block => toMcpBlock(block));

	return {
		response: { content },
		recorded: { type: 'blocks', content },
	} satisfies Converted;
}

function toMcpBlock(block: ReadBlock): ResponseContent {
	switch (block.type) {
		case 'text':
			return { type: block.type, text: block.text };
		case 'image':
			return { type: block.type, data: block.data, mimeType: block.mimeType };
		case 'audio':
			return { type: block.type, data: block.data, mimeType: block.mimeType };
		case 'resource':
			return { type: block.type, resource: block.resource };
		case 'resource_link': {
			const mcp: Writable<LinkContent> = {
				type: block.type,
				uri: block.uri,
				name: block.name,
			};
			if (typeof block.mimeType !== 'undefined') mcp.mimeType = block.mimeType;
			if (typeof block.description !== 'undefined') mcp.description = block.description;
			return mcp;
		}
	}
}
