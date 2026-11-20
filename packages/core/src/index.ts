import type { EffortLevel, ThinkingConfig } from '@anthropic-ai/claude-agent-sdk';
import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { InferInsertModel } from 'drizzle-orm';
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { ConditionalKeys, Except, JsonValue } from 'type-fest';

import type { ToolMetadata } from './run/parse.ts';
import type { CONTENT_TAG, ERROR_TAG, STRUCTURED_TAG } from './tags.ts';

/** Augmented by the generated `.ascendo/types/servers.d.ts`: server stem -> schema module + tool modules. */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by declaration merging
export interface Servers {}

export interface Annotations {
	readonly audience?: readonly ('user' | 'assistant')[];
	readonly priority?: number;
	readonly lastModified?: string;
}

interface ContentBase {
	readonly [CONTENT_TAG]: true;
	readonly annotations?: Annotations;
}

export interface TextBlock extends ContentBase {
	readonly type: 'text';
	readonly text: string;
}

export interface ImageBlock extends ContentBase {
	readonly type: 'image';
	readonly data: string;
	readonly mimeType: string;
}

export interface AudioBlock extends ContentBase {
	readonly type: 'audio';
	readonly data: string;
	readonly mimeType: string;
}

export interface BlobResource {
	readonly uri: string;
	readonly mimeType: string;
	readonly blob: string;
}

export interface ResourceBlock extends ContentBase {
	readonly type: 'resource';
	readonly resource: BlobResource;
}

export interface LinkBlock extends ContentBase {
	readonly type: 'resource_link';
	readonly uri: string;
	readonly name: string;
	readonly mimeType?: string;
	readonly description?: string;
}

/** A file that the fake server reads when it answers; the file extension selects the block type. */
export interface FileBlock extends ContentBase {
	readonly type: 'file';
	readonly url: string;
}

export type ContentBlock =
	| TextBlock
	| ImageBlock
	| AudioBlock
	| ResourceBlock
	| LinkBlock
	| FileBlock;

export interface Structured {
	readonly [STRUCTURED_TAG]: JsonValue;
}

export interface ToolError {
	readonly [ERROR_TAG]: string;
}

/** A string is one text block, never parsed. Objects must come from a context helper or an asset import. */
export type ToolResult = string | ContentBlock | readonly ContentBlock[] | Structured | ToolError;

export interface Call {
	readonly attempt: number;
}

export interface InputSchema<Input = unknown, Output = Input> {
	readonly '~standard': StandardSchemaV1.Props<Input, Output> &
		StandardJSONSchemaV1.Props<Input, Output>;
}

interface HasInput<Schema> {
	readonly input: Schema;
}

interface HasOutput<Schema> {
	readonly output: Schema;
}

type Infer<Schema> = Schema extends InputSchema ? StandardSchemaV1.InferOutput<Schema> : never;
type InputOf<T> = T extends HasInput<infer Schema> ? Infer<Schema> : never;
type ValueOf<T> = T extends HasOutput<infer Schema> ? Infer<Schema> : JsonValue;

export interface ToolContext<Input, Value> {
	readonly input: Input;
	readonly db: NodeSQLiteDatabase;
	readonly call: Call;
	readonly error: (message: string) => ToolError;
	/** `structuredContent` plus its serialized JSON as a text block; validated against `output`. */
	readonly structured: (value: Value) => Structured;
	/** Content block chosen by the file extension of a resolved file URL. */
	readonly file: (specifier: string) => FileBlock;
	readonly link: (link: Except<LinkBlock, typeof CONTENT_TAG | 'type'>) => LinkBlock;
}

/**
 * The default export of a `servers/<server>/<tool>.ts` file; the file stem is the tool name.
 * The MCP tool metadata is advertised in `tools/list` as it is.
 */
export interface Tool<
	In extends InputSchema,
	Out extends InputSchema | undefined = undefined,
> extends ToolMetadata {
	readonly input: In;
	/** Advertised as `outputSchema`; types `structured()` and the value graders see. */
	readonly output?: Out;
	readonly handler: (
		ctx: ToolContext<Infer<In>, Out extends InputSchema ? Infer<Out> : JsonValue>,
	) => ToolResult;
}

export type Rows<Schema> = {
	readonly [K in ConditionalKeys<Schema, SQLiteTable>]?: Schema[K] extends infer Table extends
		SQLiteTable
		? readonly InferInsertModel<Table>[]
		: never;
};

export interface Fault {
	readonly attempt?: number;
	readonly error: string;
}

export type Faults<S extends keyof Servers> = {
	readonly [T in keyof Servers[S]['tools']]?: readonly Fault[];
};

export interface ServerWorld<S extends keyof Servers> {
	readonly rows?: Rows<Servers[S]['schema']>;
	readonly faults?: Faults<S>;
}

/** The default export of a task's `+world.ts`; files under `+workspace/` complete the world. */
export type World = {
	readonly [S in keyof Servers]?: ServerWorld<S>;
};

export interface TextResult {
	readonly type: 'text';
	readonly text: string;
}

export interface StructuredResult<Value> {
	readonly type: 'structured';
	readonly value: Value;
}

export interface ErrorResult {
	readonly type: 'error';
	readonly text: string;
}

/** Graders see text and structured results; other content blocks are recorded but not gradable yet. */
export type CallResult<Value> = TextResult | StructuredResult<Value> | ErrorResult;

export interface RecordedCall<T> {
	readonly attempt: number;
	readonly input: InputOf<T>;
	readonly result: CallResult<ValueOf<T>>;
}

/** A tool the agent used, by harness name, including built-ins such as `Skill` and `Write`. */
export interface ToolUse {
	readonly id: string;
	readonly name: string;
	readonly input: JsonValue;
}

export interface TextPart {
	readonly type: 'text';
	readonly text: string;
}

export interface ThinkingPart {
	readonly type: 'thinking';
	readonly text: string;
}

export interface ToolUsePart extends ToolUse {
	readonly type: 'tool_use';
}

export interface ToolResultPart {
	readonly type: 'tool_result';
	readonly toolUseId: string;
	readonly result: CallResult<JsonValue>;
}

export type TranscriptPart = TextPart | ThinkingPart | ToolUsePart | ToolResultPart;

export interface Message {
	readonly role: 'user' | 'assistant';
	readonly parts: readonly TranscriptPart[];
}

export type ServerCalls<S extends keyof Servers> = {
	readonly [T in keyof Servers[S]['tools']]: readonly RecordedCall<Servers[S]['tools'][T]>[];
};

/** Harness-agnostic transcript; the raw transcript is stored separately. */
export interface Transcript {
	readonly messages: readonly Message[];
	/** Indexes below are computed on first access, frozen, and shared by every grader in the run. */
	readonly reply: string;
	readonly toolUses: readonly ToolUse[];
	readonly calls: { readonly [S in keyof Servers]: ServerCalls<S> };
}

export interface WorkspaceChange {
	readonly path: string;
	readonly status: 'created' | 'modified' | 'deleted';
}

export interface Workspace {
	/** The copy of the final workspace in the results directory. */
	readonly root: string;
	/** Paths whose content hash differs between the start and the end of the run. */
	readonly changes: readonly WorkspaceChange[];
}

export interface GradeContext {
	readonly transcript: Transcript;
	readonly workspace: Workspace;
	/** Final state of each server's database. */
	readonly db: { readonly [S in keyof Servers]: NodeSQLiteDatabase };
}

export interface Score {
	/** From 0 to 1. */
	readonly score: number;
	readonly rationale?: string;
}

/** The default export of a `+graders/*.ts` file; the file stem is its ID. */
export interface Grader {
	/** Relative weight in the run score. Defaults to 1. */
	readonly weight?: number;
	/** A required grader scoring below 1 sets the run score to 0. */
	readonly required?: boolean;
	readonly check: (ctx: GradeContext) => Score | Promise<Score>;
}

export interface ModelSettings {
	/** Model ID or alias. */
	readonly model?: string;
	readonly effort?: EffortLevel;
	readonly thinking?: ThinkingConfig;
}

export interface RunSettings extends ModelSettings {
	readonly model: string;
}

export interface Models {
	/** The agent under test. */
	readonly run: RunSettings;
	/** LLM-backed tool handlers. Each unset field falls back to `run`. */
	readonly mock?: ModelSettings;
	/** `+graders/*.md` judges. Each unset field falls back to `run`. */
	readonly judge?: ModelSettings;
}

/** The default export of `evals/+config.ts`. */
export interface Config {
	readonly models: Models;
	/** Runs per task. Defaults to 3. */
	readonly runs?: number;
	/** Also runs each task without skills, as a baseline. Defaults to false. */
	readonly ablation?: boolean;
}

export { clean } from '#clean.ts';
export { AscendoError, formatError } from '#errors.ts';
export { runSuite, type Report, type RunOptions, type RunResult } from '#run/run.ts';
export { sync, type SyncOptions } from '#sync/sync.ts';
