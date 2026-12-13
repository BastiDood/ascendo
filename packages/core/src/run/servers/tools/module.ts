import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { Except, JsonValue } from 'type-fest';
import { z } from 'zod';

import type {
	ToolAnnotations as ToolAnnotationsContract,
	ToolContext,
	ToolMetadata as ToolMetadataContract,
} from '#contract/tool.ts';
import { Icon, JsonObject as Metadata } from '#run/servers/metadata.ts';

import { parseToolResult, type ToolResult } from './parse.ts';

/** A tool module is user code. The fake server thus hands it the handle of the database adapter as it is. */
export interface HandlerContext extends Except<ToolContext<unknown, JsonValue>, 'db'> {
	readonly db: unknown;
}

// A Standard Schema comes from a schema library that validates its own results. `z.custom` thus
// only checks that each of its functions is a function. A `z.function()` would wrap every call.
const JsonSchemaConverter = z.looseObject({
	input: z.custom<StandardJSONSchemaV1.Converter['input']>(
		value => typeof value === 'function',
		'Expected a function.',
	),
	output: z.custom<StandardJSONSchemaV1.Converter['output']>(
		value => typeof value === 'function',
		'Expected a function.',
	),
});

const StandardProps = z.looseObject({
	version: z.literal(1),
	vendor: z.string(),
	validate: z.custom<StandardSchemaV1.Props['validate']>(
		value => typeof value === 'function',
		'Expected a function.',
	),
	jsonSchema: JsonSchemaConverter,
});

const Schema = z.looseObject({ '~standard': StandardProps });

// The MCP tool metadata. These copies reject the unknown keys that MCP would strip. Each `satisfies` turns a key that the contract adds or removes into a build error.
const ToolAnnotations = z.strictObject({
	title: z.string().exactOptional(),
	readOnlyHint: z.boolean().exactOptional(),
	destructiveHint: z.boolean().exactOptional(),
	idempotentHint: z.boolean().exactOptional(),
	openWorldHint: z.boolean().exactOptional(),
} satisfies Record<keyof ToolAnnotationsContract, z.ZodType>);

// Ascendo computes `name`, `inputSchema`, and `outputSchema`. The fake server does not support the tasks of `execution`.
const ToolMetadata = z.strictObject({
	title: z.string().exactOptional(),
	description: z.string(),
	annotations: ToolAnnotations.exactOptional(),
	icons: z.array(Icon).exactOptional(),
	_meta: Metadata.exactOptional(),
} satisfies Record<
	keyof ToolMetadataContract,
	z.ZodType
>) satisfies z.ZodType<ToolMetadataContract>;

const Manifest = ToolMetadata.extend({
	input: Schema,
	output: Schema.exactOptional(),
});

export const HandlerModule = z.object({
	// Each call returns the result of user code, which the output parses. Ascendo builds the context.
	// Its schema thus only types it and passes it on as it is. The transform throws the error class
	// of an invalid result. Its type argument names the result for the declaration of this schema.
	default: z.function({
		input: [z.custom<HandlerContext>()],
		output: z.unknown().transform<ToolResult>(parseToolResult),
	}),
});

export interface ToolExport extends z.infer<typeof Manifest> {
	readonly handler: z.infer<typeof HandlerModule>['default'];
}

export const ToolModule = z.object({
	default: z.strictObject({ manifest: Manifest, handler: z.function() }),
});
