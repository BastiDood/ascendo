import type {
	InputSchema,
	ToolAnnotations as ToolAnnotationsContract,
	ToolContext,
	ToolMetadata as ToolMetadataContract,
} from '@ascendo/core';
import type { Except, JsonValue } from 'type-fest';
import { z } from 'zod';

import type { Database } from '#database/index.ts';
import { accepts } from '#schema.ts';
import { Icon, JsonObject as Metadata } from '#servers/metadata.ts';

import { parseToolResult } from './parse.ts';

/** A tool module is user code. The fake server thus hands it the handle of the database adapter as it is. */
export interface HandlerContext extends Except<ToolContext<unknown, JsonValue>, 'db'> {
	readonly db: Database['handle'];
}

const acceptsStandard = accepts(
	z.object({
		version: z.literal(1),
		vendor: z.string(),
		validate: z.function(),
		jsonSchema: z.object({ input: z.function(), output: z.function() }),
	}),
);

// A schema can be callable. Keep the original receiver for each vendor method.
const Schema = z.transform((schema: InputSchema | null | undefined, { issues }) => {
	if (schema !== null && typeof schema !== 'undefined' && acceptsStandard(schema['~standard'])) {
		return schema;
	}
	issues.push({
		code: 'custom',
		input: schema,
		message: 'Expected a Standard Schema with Standard JSON Schema support.',
	});
	return z.NEVER;
});

// The MCP tool metadata. These copies reject the unknown keys that MCP would strip. Each `satisfies` turns a key that the contract adds or removes into a build error.
const ToolAnnotations = z.strictObject({
	title: z.string().exactOptional(),
	readOnlyHint: z.boolean().exactOptional(),
	destructiveHint: z.boolean().exactOptional(),
	idempotentHint: z.boolean().exactOptional(),
	openWorldHint: z.boolean().exactOptional(),
} satisfies Record<keyof ToolAnnotationsContract, z.ZodType>);

// Ascendo computes `name`, `inputSchema`, and `outputSchema`. The fake server does not support the tasks of `execution`.
const { shape: ToolMetadata } = z.strictObject({
	title: z.string().exactOptional(),
	description: z.string(),
	annotations: ToolAnnotations.exactOptional(),
	icons: z.array(Icon).exactOptional(),
	_meta: Metadata.exactOptional(),
} satisfies Record<
	keyof ToolMetadataContract,
	z.ZodType
>) satisfies z.ZodType<ToolMetadataContract>;

type Manifest = z.infer<typeof Manifest>;
const Manifest = z.strictObject({ ...ToolMetadata, input: Schema, output: Schema.exactOptional() });

type Handler = z.infer<typeof Handler>;
const Handler = z.function({
	input: [z.custom<HandlerContext>()],
	output: z.unknown().transform(parseToolResult),
});

export const HandlerModule = z.object({ default: Handler });

export interface ToolExport extends Manifest {
	readonly handler: Handler;
}

export const ToolModule = z.object({
	default: z.strictObject({ manifest: Manifest, handler: z.function() }),
});
