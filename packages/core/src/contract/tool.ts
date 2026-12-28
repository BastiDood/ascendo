import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { Except, JsonValue } from 'type-fest';

import type { Annotations, Icon, ResponseContent } from './mcp.ts';
import type { Database } from './servers.ts';
import type { ContentTag, CONTENT_TAG, ERROR_TAG, STRUCTURED_TAG } from './tags.ts';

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

export type LinkInput = Except<LinkBlock, ContentTag | 'type'>;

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

/** A string is one text block, never parsed. Objects must come from a context helper. */
export type ToolResult = string | ContentBlock | readonly ContentBlock[] | Structured | ToolError;

export interface Call {
	readonly attempt: number;
}

interface SchemaProps<Input, Output>
	extends StandardSchemaV1.Props<Input, Output>, StandardJSONSchemaV1.Props<Input, Output> {}

export interface InputSchema<Input = unknown, Output = Input> {
	readonly '~standard': SchemaProps<Input, Output>;
}

interface HasInput<Schema> {
	readonly input: Schema;
}

interface HasOutput<Schema> {
	readonly output: Schema;
}

type Infer<Schema> = Schema extends InputSchema ? StandardSchemaV1.InferOutput<Schema> : never;
type InferInput<Schema> = Schema extends InputSchema ? StandardSchemaV1.InferInput<Schema> : never;
type InputOf<T> = T extends HasInput<infer Schema> ? InferInput<Schema> : never;
type ValueOf<T> = T extends HasOutput<infer Schema> ? Infer<Schema> : JsonValue;

export interface ToolContext<Input, Value> {
	readonly input: Input;
	readonly db: Database;
	readonly call: Call;
	readonly error: (message: string) => ToolError;
	/** `structuredContent` plus its serialized JSON as a text block; validated against `output`. */
	readonly structured: (value: Value) => Structured;
	/** Content block chosen by the file extension of a resolved file URL. */
	readonly file: (specifier: string) => FileBlock;
	readonly link: (link: LinkInput) => LinkBlock;
}

/** The MCP `ToolAnnotations`; Claude Code reads the hints for concurrency, retries, and permissions. */
export interface ToolAnnotations {
	readonly title?: string;
	readonly readOnlyHint?: boolean;
	readonly destructiveHint?: boolean;
	readonly idempotentHint?: boolean;
	readonly openWorldHint?: boolean;
}

/** The fields of the MCP `Tool` definition that a tool file copies from the real server. */
export interface ToolMetadata {
	readonly title?: string;
	readonly description: string;
	readonly annotations?: ToolAnnotations;
	readonly icons?: readonly Icon[];
	readonly _meta?: Readonly<Record<string, JsonValue>>;
}

/** The MCP metadata and schemas supplied to `defineTool`. */
export interface Tool extends ToolMetadata {
	readonly input: InputSchema;
	readonly output?: InputSchema;
}

type ToolHandler<T extends Tool> = (ctx: ToolContext<Infer<T['input']>, ValueOf<T>>) => ToolResult;

/** Bind the handler's types to the manifest without registering a handler on the shared module. */
export function defineTool<T extends Tool>(manifest: T) {
	return { manifest, handler: handler<T> };
}

function handler<T extends Tool>(fn: ToolHandler<T>) {
	return fn;
}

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

export interface BlocksResult {
	readonly type: 'blocks';
	readonly content: readonly ResponseContent[];
}

export type CallResult<Value> = TextResult | StructuredResult<Value> | ErrorResult | BlocksResult;

/** One call of the fake tool `T` as graders see it. */
export type RecordedCall<T> = CallRecord<InputOf<T>, ValueOf<T>>;

export interface CallRecord<Input, Value> {
	/** The place of the acceptance among all calls of the Session. */
	readonly dispatch: number;
	/** The place of the answer in the same count. */
	readonly returned: number;
	/** When the Fake Server accepted the call. */
	readonly dispatchedAt: string;
	/** When the Fake Server had answered. */
	readonly returnedAt: string;
	readonly threadId?: string;
	readonly toolUseId?: string;
	readonly attempt: number;
	readonly input: Input;
	readonly result: CallResult<Value>;
}
