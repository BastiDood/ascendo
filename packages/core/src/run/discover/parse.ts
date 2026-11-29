import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import type { DatabaseAdapter } from '#adapter/database.ts';
import type { EndpointHarness, ProcessHarness } from '#adapter/harness.ts';
import type { McpHost } from '#adapter/mcp.ts';
import type { Config, SessionSettings } from '#contract/config.ts';
import type { Grader } from '#contract/grade.ts';
import type {
	Icon as IconContract,
	ToolAnnotations as ToolAnnotationsContract,
	ToolContext,
	ToolMetadata as ToolMetadataContract,
	ToolResult,
} from '#contract/tool.ts';
import type { Fault as FaultContract } from '#contract/world.ts';
import { AscendoError } from '#errors.ts';
import { ROLES } from '#run/role.ts';

export class InvalidSuiteFileError extends AscendoError {
	override readonly name = 'InvalidSuiteFileError';
	readonly file: string;

	constructor(file: string, cause: z.ZodError) {
		super(`${file} is invalid.`, { cause });
		this.file = file;
	}
}

/** Every suite file is parsed here once, so that nothing downstream handles unparsed values. */
export function parseSuiteFile<Output>(schema: z.ZodType<Output>, value: unknown, file: string) {
	const { success, data, error } = schema.safeParse(value);
	if (success) return data;
	throw new InvalidSuiteFileError(file, error);
}

/** A tool module is user code, so the fake server hands it the handle of the database adapter as it is. */
export interface HandlerContext extends Omit<ToolContext<unknown, JsonValue>, 'db'> {
	readonly db: unknown;
}

type ToolHandler = (ctx: HandlerContext) => ToolResult;

// `z.function()` would wrap each function; `z.custom` keeps the original.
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

// The overrides apply on top of the run settings, so that a session takes them as they are.
const SessionOverrides = ModelSettings.extend({
	maxTurns: Count.exactOptional(),
	maxBudgetUsd: z.number().positive().exactOptional(),
}) satisfies z.ZodType<Partial<SessionSettings>>;
export type SessionOverrides = z.infer<typeof SessionOverrides>;

// A skill or an agent of the plugin under test, named as the session names it.
const Trigger = z.string().regex(/^[^:\s]+:[^:\s]+$/v, 'Expected <plugin>:<name>.');

const TURN_REFERENCE = /^[^\/]+\/[^\/]+$/v;

// A turn of a conversation, as `<conversation>/<turn>`, which is also the key of the turn.
const TurnReference = z.string().regex(TURN_REFERENCE, 'Expected <conversation>/<turn>.');

// Every case states what it measures, so that no verdict rests on a default.
const CaseRole = z.enum(ROLES);

// The plugins that a session loads together, by the names of the plugin source.
const PluginSet = z.array(z.string().min(1)).min(1);

export const PromptFrontMatter = SessionOverrides.extend({
	role: CaseRole,
	plugins: PluginSet.exactOptional(),
	// A case without triggers expects none.
	triggers: z.array(Trigger).default([]),
	after: TurnReference.exactOptional(),
});

export const TurnFrontMatter = SessionOverrides.extend({
	after: z.string().exactOptional(),
	plugins: PluginSet.exactOptional(),
});

const Weight = z.number().min(0).default(1);

export const JudgeFrontMatter = ModelSettings.extend({
	votes: Count.default(3),
	weight: Weight,
	required: z.boolean().default(false),
});
export type JudgeFrontMatter = z.infer<typeof JudgeFrontMatter>;

// An adapter is a plain object of functions, which `z.custom` keeps as it is.
const AdapterFunction = z.custom(value => typeof value === 'function', 'Expected a function.');

const ProcessHarnessShape = z.looseObject({
	reach: z.literal('process'),
	version: AdapterFunction,
	start: AdapterFunction,
});

const EndpointHarnessShape = ProcessHarnessShape.extend({ reach: z.literal('endpoint') });

const DatabaseShape = z.looseObject({
	ddl: AdapterFunction,
	isTable: AdapterFunction,
	open: AdapterFunction,
});

const McpShape = z.looseObject({ serve: AdapterFunction });

const ProcessHarnessExport = z.custom<ProcessHarness>(
	matches(ProcessHarnessShape),
	'Expected a harness that reaches the servers in this process, such as CLAUDE from @ascendo/claude.',
);

const EndpointHarnessExport = z.custom<EndpointHarness>(
	matches(EndpointHarnessShape),
	'Expected a harness that reaches the servers at an endpoint.',
);

const DatabaseExport = z.custom<DatabaseAdapter>(
	matches(DatabaseShape),
	'Expected a database adapter, such as DRIZZLE from @ascendo/drizzle.',
);

const McpExport = z.custom<McpHost>(
	matches(McpShape),
	'Expected an MCP host, such as MCP from @ascendo/mcp.',
);

/** The predicate of `z.custom`, which keeps the adapter as it is instead of a parsed copy. */
function matches(shape: z.ZodType) {
	return (value: unknown) => {
		const { success } = shape.safeParse(value);
		return success;
	};
}

const ConfigBase = z.strictObject({
	database: DatabaseExport.exactOptional(),
	models: z.strictObject({
		run: RunSettings,
		judge: ModelSettings.exactOptional(),
	}),
	concurrency: Count.default(1),
	plugins: PluginSet.exactOptional(),
});

// A harness that runs the servers in this process takes no MCP host, so that the config cannot name one it ignores.
const ConfigExport = z.union([
	ConfigBase.extend({ harness: ProcessHarnessExport }),
	ConfigBase.extend({ harness: EndpointHarnessExport, mcp: McpExport.exactOptional() }),
]) satisfies z.ZodType<Config>;
export type ConfigExport = z.infer<typeof ConfigExport>;

// The MCP tool metadata. These copies reject the unknown keys that MCP would strip. Each `satisfies` turns a key that the contract adds or removes into a build error.
const ToolAnnotations = z.strictObject({
	title: z.string().exactOptional(),
	readOnlyHint: z.boolean().exactOptional(),
	destructiveHint: z.boolean().exactOptional(),
	idempotentHint: z.boolean().exactOptional(),
	openWorldHint: z.boolean().exactOptional(),
} satisfies Record<keyof ToolAnnotationsContract, z.ZodType>);

const Icon = z.strictObject({
	src: z.string(),
	mimeType: z.string().exactOptional(),
	sizes: z.array(z.string()).exactOptional(),
	theme: z.enum(['light', 'dark']).exactOptional(),
} satisfies Record<keyof IconContract, z.ZodType>);

// Ascendo computes `name`, `inputSchema`, and `outputSchema`, and the fake server does not support the tasks of `execution`.
const ToolMetadata = z.strictObject({
	title: z.string().exactOptional(),
	description: z.string(),
	annotations: ToolAnnotations.exactOptional(),
	icons: z.array(Icon).exactOptional(),
	_meta: z.record(z.string(), z.json()).exactOptional(),
} satisfies Record<
	keyof ToolMetadataContract,
	z.ZodType
>) satisfies z.ZodType<ToolMetadataContract>;

const ToolExport = ToolMetadata.extend({
	input: Schema,
	output: Schema.exactOptional(),
	handler: z.custom<ToolHandler>(value => typeof value === 'function', 'Expected a function.'),
});
export type ToolExport = z.infer<typeof ToolExport>;

const Fault = z.strictObject({
	attempt: Count.exactOptional(),
	error: z.string(),
}) satisfies z.ZodType<FaultContract>;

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
	weight: Weight,
	required: z.boolean().default(false),
	check: z.custom<Grader['check']>(value => typeof value === 'function', 'Expected a function.'),
}) satisfies z.ZodType<Grader>;
export type GraderExport = z.infer<typeof GraderExport>;

// Any export is allowed, because a schema module can also export views, relations, and helpers.
export const SchemaModule = z.record(z.string(), z.unknown());
export type SchemaModule = z.infer<typeof SchemaModule>;

export const ConfigModule = z.object({ default: ConfigExport });
export const ToolModule = z.object({ default: ToolExport });
export const WorldModule = z.object({ default: WorldExport });
export const GraderModule = z.object({ default: GraderExport });
