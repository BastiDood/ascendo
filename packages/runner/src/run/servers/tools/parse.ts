import {
	type ContentBlock as ContentBlockContract,
	type Structured,
	type ToolError,
	AscendoError,
} from '@ascendo/core';
import { CONTENT_TAG, ERROR_TAG, STRUCTURED_TAG } from '@ascendo/core/harness';
import { z } from 'zod';

import { Annotations, JsonObject } from '#run/servers/metadata.ts';

/** A tool handler returned a value that is no tool result. */
export class InvalidToolResultError extends AscendoError {
	override readonly name = 'InvalidToolResultError';

	constructor(cause: z.ZodError) {
		super('The tool handler returned an invalid result.', { cause });
	}
}

// Only a context helper sets the tag. A plain object thus never parses as a block.
const ContentBase = {
	[CONTENT_TAG]: z.literal(true),
	annotations: Annotations.exactOptional(),
};

const Text = z.strictObject({ type: z.literal('text'), text: z.string() });
const Media = { data: z.string(), mimeType: z.string() };
const Image = z.strictObject({ type: z.literal('image'), ...Media });
const Audio = z.strictObject({ type: z.literal('audio'), ...Media });
const Resource = z.strictObject({
	type: z.literal('resource'),
	resource: z.strictObject({ uri: z.string(), mimeType: z.string(), blob: z.string() }),
});
const Link = z.strictObject({
	type: z.literal('resource_link'),
	uri: z.string(),
	name: z.string(),
	mimeType: z.string().exactOptional(),
	description: z.string().exactOptional(),
});

export const ResponseBlock = z.discriminatedUnion('type', [Text, Image, Audio, Resource, Link]);

/** What a call returned as the Runner stores it. */
export const RecordedResult = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('text'), text: z.string() }),
	z.strictObject({ type: z.literal('error'), text: z.string() }),
	z.strictObject({ type: z.literal('structured'), value: z.unknown() }),
	z.strictObject({
		type: z.literal('blocks'),
		content: z.array(ResponseBlock),
	}),
]);

const ContentBlock = z.discriminatedUnion('type', [
	z.strictObject({ ...Text.shape, ...ContentBase }),
	z.strictObject({ ...Image.shape, ...ContentBase }),
	z.strictObject({ ...Audio.shape, ...ContentBase }),
	z.strictObject({ ...Resource.shape, ...ContentBase }),
	z.strictObject({ ...Link.shape, ...ContentBase }),
	z.strictObject({ ...ContentBase, type: z.literal('file'), url: z.string() }),
]);

/** A structured result. Its value is an object, as `structuredContent` of MCP is. */
export interface StructuredObject extends Structured {
	readonly [STRUCTURED_TAG]: JsonObject;
}

/**
 * A tool result that parsed. It is declared from the interfaces of the contract. The declarations of
 * the schemas that parse it can then name it. An inferred type would spell out the tag symbols,
 * which no declaration outside this file can name.
 */
export type ToolResult =
	| string
	| ContentBlockContract
	| ContentBlockContract[]
	| StructuredObject
	| ToolError;

const ToolResult = z.union([
	z.string(),
	ContentBlock,
	z.array(ContentBlock),
	z.strictObject({ [STRUCTURED_TAG]: JsonObject }),
	z.strictObject({ [ERROR_TAG]: z.string() }),
]) satisfies z.ZodType<ToolResult>;

/** What a tool handler returned. The handler is user code. Its type thus guarantees nothing. */
export function parseToolResult(value: unknown) {
	try {
		return ToolResult.parse(value);
	} catch (error) {
		throw error instanceof z.ZodError ? new InvalidToolResultError(error) : error;
	}
}
