import type {
	Icon as McpIcon,
	Tool as McpTool,
	ToolAnnotations as McpToolAnnotations,
} from '@modelcontextprotocol/sdk/types';
import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { JsonValue, ReadonlyDeep } from 'type-fest';
import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import type { Grader, ToolContext, ToolResult } from '#index.ts';

export class InvalidSuiteFileError extends AscendoError {
	override readonly name = 'InvalidSuiteFileError';
	readonly file: string;

	constructor(file: string, cause: z.ZodError) {
		super(`${file} is invalid.`, { cause });
		this.file = file;
	}
}

export type HandlerContext = ToolContext<unknown, JsonValue>;

type ToolHandler = (ctx: HandlerContext) => ToolResult;

// `z.function()` would wrap each function; `z.custom` keeps the original.
const JsonSchemaConverter = z.looseObject({
	input: z.custom<StandardJSONSchemaV1.Converter['input']>(isFunction, 'Expected a function.'),
	output: z.custom<StandardJSONSchemaV1.Converter['output']>(isFunction, 'Expected a function.'),
});

const StandardProps = z.looseObject({
	version: z.literal(1),
	vendor: z.string(),
	validate: z.custom<StandardSchemaV1.Props['validate']>(isFunction, 'Expected a function.'),
	jsonSchema: JsonSchemaConverter,
});

const Schema = z.looseObject({ '~standard': StandardProps });

const Count = z.int().min(1);

const Thinking = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('adaptive') }),
	z.strictObject({ type: z.literal('disabled') }),
	z.strictObject({ type: z.literal('enabled'), budgetTokens: Count.exactOptional() }),
]);

const Effort = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);

const ModelSettings = z.strictObject({
	model: z.string().exactOptional(),
	effort: Effort.exactOptional(),
	thinking: Thinking.exactOptional(),
});

const RunSettings = ModelSettings.extend({ model: z.string() });

// The keys are Agent SDK options, so the overrides pass to the session as they are.
export const PromptFrontMatter = ModelSettings.extend({
	maxTurns: Count.exactOptional(),
	maxBudgetUsd: z.number().positive().exactOptional(),
	skills: z.array(z.string()).exactOptional(),
});
export type PromptFrontMatter = z.infer<typeof PromptFrontMatter>;

export const JudgeFrontMatter = ModelSettings.extend({
	votes: Count.exactOptional(),
	weight: z.number().min(0).exactOptional(),
	required: z.boolean().exactOptional(),
});
export type JudgeFrontMatter = z.infer<typeof JudgeFrontMatter>;

const ConfigExport = z.strictObject({
	models: z.strictObject({
		run: RunSettings,
		mock: ModelSettings.exactOptional(),
		judge: ModelSettings.exactOptional(),
	}),
	runs: Count.exactOptional(),
	ablation: z.boolean().exactOptional(),
});

// The MCP tool metadata. The MCP schemas strip unknown keys, so these copies reject them. Each `satisfies` turns a key that the SDK adds or removes into a build error.
const ToolAnnotations = z.strictObject({
	title: z.string().exactOptional(),
	readOnlyHint: z.boolean().exactOptional(),
	destructiveHint: z.boolean().exactOptional(),
	idempotentHint: z.boolean().exactOptional(),
	openWorldHint: z.boolean().exactOptional(),
} satisfies Record<keyof McpToolAnnotations, z.ZodType>);

const Icon = z.strictObject({
	src: z.string(),
	mimeType: z.string().exactOptional(),
	sizes: z.array(z.string()).exactOptional(),
	theme: z.enum(['light', 'dark']).exactOptional(),
} satisfies Record<keyof McpIcon, z.ZodType>);

// Ascendo computes `name`, `inputSchema`, and `outputSchema`, and the fake server does not support the tasks of `execution`.
const ToolMetadata = z.strictObject({
	title: z.string().exactOptional(),
	description: z.string(),
	annotations: ToolAnnotations.exactOptional(),
	icons: z.array(Icon).exactOptional(),
	_meta: z.record(z.string(), z.json()).exactOptional(),
} satisfies Record<
	Exclude<keyof McpTool, 'name' | 'inputSchema' | 'outputSchema' | 'execution'>,
	z.ZodType
>);
export type ToolMetadata = ReadonlyDeep<z.infer<typeof ToolMetadata>>;

const ToolExport = ToolMetadata.extend({
	input: Schema,
	output: Schema.exactOptional(),
	handler: z.custom<ToolHandler>(isFunction, 'Expected a function.'),
});
export type ToolExport = z.infer<typeof ToolExport>;

const Fault = z.strictObject({ attempt: Count.exactOptional(), error: z.string() });

const Row = z.record(z.string(), z.unknown());

// Rows use the export name of their table in `+schema.ts`, so that a world names the same identifier as the schema code.
const Rows = z.record(z.string(), z.array(Row));
export type Rows = z.infer<typeof Rows>;

const ServerWorld = z.strictObject({
	rows: Rows.exactOptional(),
	faults: z.record(z.string(), z.array(Fault)).exactOptional(),
});

const WorldExport = z.record(z.string(), ServerWorld);
export type WorldExport = z.infer<typeof WorldExport>;

const GraderExport = z.strictObject({
	weight: z.number().min(0).exactOptional(),
	required: z.boolean().exactOptional(),
	check: z.custom<Grader['check']>(isFunction, 'Expected a function.'),
});
export type GraderExport = z.infer<typeof GraderExport>;

// Any export is allowed, because a schema module can also export views, relations, and helpers.
export const SchemaModule = z.record(z.string(), z.unknown());
export type SchemaModule = z.infer<typeof SchemaModule>;

export const ConfigModule = z.object({ default: ConfigExport });
export const ToolModule = z.object({ default: ToolExport });
export const WorldModule = z.object({ default: WorldExport });
export const GraderModule = z.object({ default: GraderExport });

function isFunction(value: unknown) {
	return typeof value === 'function';
}
