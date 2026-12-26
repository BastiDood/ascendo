import type { CallResult } from '@ascendo/core';
import {
	type LinkContent,
	type ResponseContent,
	type ToolResponse,
	CONTENT_TAG,
	ERROR_TAG,
	STRUCTURED_TAG,
} from '@ascendo/core/harness';
import type { Writable, WritableDeep } from 'type-fest';

import type { JsonObject } from '#run/servers/metadata.ts';

import { readBlock, type ReadBlock } from './files.ts';
import type { ToolResult } from './parse.ts';

export interface Converted {
	readonly response: WritableDeep<ToolResponse>;
	/** What graders see in `trace.calls`. */
	readonly recorded: CallResult<unknown>;
}

export async function convertResult(result: ToolResult): Promise<Converted> {
	if (typeof result === 'string') return convertText(result);
	if (ERROR_TAG in result) return convertError(result[ERROR_TAG]);
	if (STRUCTURED_TAG in result) return convertStructured(result[STRUCTURED_TAG]);

	const blocks = CONTENT_TAG in result ? [result] : result;
	return convertBlocks(await Promise.all(blocks.map(async block => await readBlock(block))));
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
