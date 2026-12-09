import { z } from 'zod';

import { CONTENT_TAG, ERROR_TAG, STRUCTURED_TAG } from '#contract/tags.ts';
import type {
	Annotations as AnnotationsContract,
	ContentBlock as ContentBlockContract,
	Structured,
	ToolError,
} from '#contract/tool.ts';
import { AscendoError } from '#errors.ts';

/** A tool handler returned a value that is no tool result. */
export class InvalidToolResultError extends AscendoError {
	override readonly name = 'InvalidToolResultError';

	constructor(cause: z.ZodError) {
		super('The tool handler returned an invalid result.', { cause });
	}
}

const Annotations = z.strictObject({
	audience: z.array(z.enum(['user', 'assistant'])).exactOptional(),
	priority: z.number().exactOptional(),
	// MCP requires an ISO 8601 date and time with a `Z` or an offset.
	lastModified: z.iso.datetime({ offset: true }).exactOptional(),
} satisfies Record<keyof AnnotationsContract, z.ZodType>);

// Only a context helper sets the tag. A plain object thus never parses as a block.
const ContentBase = {
	[CONTENT_TAG]: z.literal(true),
	annotations: Annotations.exactOptional(),
};

const ContentBlock = z.discriminatedUnion('type', [
	z.strictObject({ ...ContentBase, type: z.literal('text'), text: z.string() }),
	z.strictObject({
		...ContentBase,
		type: z.literal('image'),
		data: z.string(),
		mimeType: z.string(),
	}),
	z.strictObject({
		...ContentBase,
		type: z.literal('audio'),
		data: z.string(),
		mimeType: z.string(),
	}),
	z.strictObject({
		...ContentBase,
		type: z.literal('resource'),
		resource: z.strictObject({ uri: z.string(), mimeType: z.string(), blob: z.string() }),
	}),
	z.strictObject({
		...ContentBase,
		type: z.literal('resource_link'),
		uri: z.string(),
		name: z.string(),
		mimeType: z.string().exactOptional(),
		description: z.string().exactOptional(),
	}),
	z.strictObject({ ...ContentBase, type: z.literal('file'), url: z.string() }),
]);

// MCP sends a structured result as `structuredContent`, which is an object.
export const JsonObject = z.record(z.string(), z.json());
export type JsonObject = z.infer<typeof JsonObject>;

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
