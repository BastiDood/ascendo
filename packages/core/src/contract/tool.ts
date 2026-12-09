import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { Except, JsonValue } from 'type-fest';

import type { Database } from './servers.ts';
import type { CONTENT_TAG, ERROR_TAG, STRUCTURED_TAG } from './tags.ts';

export interface Annotations {
	readonly audience?: readonly ('user' | 'assistant')[];
	readonly priority?: number;
	/** An ISO 8601 date and time with a `Z` or an offset, such as `2026-12-09T17:20:52Z`. */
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

/** A string is one text block, never parsed. Objects must come from a context helper. */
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
	readonly link: (link: Except<LinkBlock, typeof CONTENT_TAG | 'type'>) => LinkBlock;
}

/** The MCP `ToolAnnotations`; Claude Code reads the hints for concurrency, retries, and permissions. */
export interface ToolAnnotations {
	readonly title?: string;
	readonly readOnlyHint?: boolean;
	readonly destructiveHint?: boolean;
	readonly idempotentHint?: boolean;
	readonly openWorldHint?: boolean;
}

export interface Icon {
	readonly src: string;
	readonly mimeType?: string;
	readonly sizes?: readonly string[];
	readonly theme?: 'light' | 'dark';
}

/** The fields of the MCP `Tool` definition that a tool file copies from the real server. */
export interface ToolMetadata {
	readonly title?: string;
	readonly description: string;
	readonly annotations?: ToolAnnotations;
	readonly icons?: readonly Icon[];
	readonly _meta?: Readonly<Record<string, JsonValue>>;
}

/**
 * The default export of a `+servers/<server>/<tool>.ts` file; the file stem is the tool name.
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

/** One call of the fake tool `T` as graders see it. */
export interface RecordedCall<T> {
	readonly attempt: number;
	readonly input: InputOf<T>;
	readonly result: CallResult<ValueOf<T>>;
}
