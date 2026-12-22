import type { JsonValue } from 'type-fest';

import type { Servers } from './servers.ts';
import type { CallRecord, RecordedCall } from './tool.ts';

/** A tool that the agent used under its harness name, including built-ins such as `Skill` and `Write`. */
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
	/** The Harness reported the completed operation without a separate request in the SDK stream. */
	readonly observedAt?: 'completion';
}

export interface ToolResultPart {
	readonly type: 'tool_result';
	readonly toolUseId: string;
	readonly result:
		| { readonly type: 'success' | 'error'; readonly text?: string }
		| { readonly type: 'structured'; readonly value: JsonValue };
}

export type TranscriptPart = TextPart | ThinkingPart | ToolUsePart | ToolResultPart;

export type MessagePhase = 'commentary' | 'partial_answer' | 'final_answer';

export interface Message {
	/** The Harness marked this message as an error. */
	readonly error?: string;
	readonly phase?: MessagePhase;
	readonly role: 'user' | 'assistant';
	readonly parts: readonly TranscriptPart[];
}

export type ServerCalls<S extends keyof Servers> = {
	readonly [T in keyof Servers[S]['tools']]: readonly RecordedCall<Servers[S]['tools'][T]>[];
};

/**
 * One run of a skill. A skill of a plugin under test has its `plugin` and its name within the
 * plugin. Any other skill has no `plugin` and the name as the harness wrote it.
 */
export interface SkillRun {
	readonly threadId?: string;
	readonly plugin?: string;
	readonly name: string;
}

export interface ServerTool {
	readonly server: string;
	readonly tool: string;
}

/** The tokens of one model. */
export interface TokenUsage {
	readonly inputTokens: number;
	readonly outputTokens: number;
	readonly cacheReadInputTokens: number;
	readonly cacheCreationInputTokens: number;
}

export interface Thread {
	readonly id: string;
	readonly parentId?: string;
	readonly parentToolUseId?: string;
	readonly agent?: string;
	readonly path?: string;
	readonly forkedFrom?: string;
	/** The last reasoning effort that the model got. */
	readonly effort?: string;
	/** What the Harness or the parent calls the work of a subagent. */
	readonly task?: string;
	/** The tokens of the thread in this session by model. A continued conversation counts only its new part. */
	readonly usage?: Readonly<Record<string, TokenUsage>>;
	/** The part of the output tokens that went into reasoning. */
	readonly reasoningTokens?: number;
	/** The replies of the model behind `usage`. */
	readonly replies?: number;
}

interface LogSource {
	readonly kind: 'log';
}

interface TranscriptSource {
	readonly kind: 'transcript';
	readonly id: string;
}

export type EvidenceSource = LogSource | TranscriptSource;

export interface SourcePosition {
	/** One SDK stream or one thread history. Positions compare only within this source. */
	readonly source: EvidenceSource;
	readonly line: number;
	readonly block: number;
}

export interface Observation {
	readonly position: SourcePosition;
	readonly threadId?: string;
	readonly parentToolUseId?: string;
	readonly messageId?: string;
	readonly timestamp?: string;
	readonly turnId?: string;
	/** Item times in milliseconds that the Harness measured. They do not define source order. */
	readonly startedAtMs?: number;
	readonly completedAtMs?: number;
}

interface JsonInput {
	readonly format: 'json';
	readonly input: JsonValue;
	readonly inputText?: string;
}

interface TextInput {
	readonly format: 'text';
	readonly input: string;
}

interface InvalidJsonInput {
	readonly format: 'invalid-json';
	readonly input: string;
	readonly inputText: string;
}

export type ToolInput = JsonInput | TextInput | InvalidJsonInput;

/** A file read identified by the Harness. Workspace paths use relative POSIX spelling. */
export interface ToolAction {
	readonly type: 'read';
	readonly path: string;
}

interface RequestIdentity extends Observation {
	readonly kind: 'request';
	readonly toolUseId: string;
	readonly name: string;
	readonly namespace?: string;
	readonly actions?: readonly ToolAction[];
	readonly mcp?: ServerTool;
}

interface JsonRequest extends RequestIdentity, JsonInput {}
interface TextRequest extends RequestIdentity, TextInput {}
interface InvalidJsonRequest extends RequestIdentity, InvalidJsonInput {}

export type ToolRequest = JsonRequest | TextRequest | InvalidJsonRequest;

export interface StructuredPart {
	readonly type: 'structured';
	readonly value: JsonValue;
}

/** A file that the Harness returned inline, such as an image or a PDF. */
export interface BlobPart {
	readonly type: 'blob';
	/** The stored copy. A Grader gets its absolute path. */
	readonly path: string;
	readonly mediaType: string;
	/** The name of the file that the agent opened. Absent when the Harness reports none. */
	readonly name?: string;
	readonly bytes: number;
	readonly digest: string;
}

/** A block that the Harness does not know. Equal blocks have equal digests. */
export interface OpaquePart {
	readonly type: 'opaque';
	/** The type that the Harness gave the block. */
	readonly tag?: string;
	/** The size of the block as UTF-8 JSON. */
	readonly bytes: number;
	readonly digest: string;
}

export type OutputPart = TextPart | StructuredPart | BlobPart | OpaquePart;

/** Whether the Harness let the operation run. */
export interface Permission {
	readonly decision: 'allowed' | 'denied';
	/** What decided in the words of the Harness, such as `rule`, `mode`, or `classifier`. */
	readonly by?: string;
	readonly reason?: string;
}

export interface ToolCompletion extends Observation {
	readonly kind: 'completion';
	readonly actions?: readonly ToolAction[];
	readonly toolUseId: string;
	/** Absent when the Harness reported no output. */
	readonly output?: readonly OutputPart[];
	/** Absent when there is output without evidence of success or failure. */
	readonly success?: boolean;
	readonly status?: string;
	/** Absent when the Harness does not tell a refusal from a failure. */
	readonly permission?: Permission;
	/** Something cut the operation off. */
	readonly interrupted?: true;
	readonly exitCode?: number;
	/** A completed operation may have no observed request. */
	readonly name?: string;
	readonly input?: JsonValue;
	readonly mcp?: ServerTool;
}

/** A named completion enriched by its request only when the native identity is unambiguous. */
export interface ToolExecution extends ToolCompletion {
	readonly name: string;
	readonly request?: ToolRequest;
}

export interface AgentEvent extends Observation {
	readonly kind: 'agent';
	readonly phase:
		| 'started'
		| 'resumed'
		| 'interacted'
		| 'interrupted'
		| 'completed'
		| 'failed'
		| 'stopped';
	readonly agentId: string;
	readonly runId?: string;
	readonly nativePhase?: string;
	readonly toolUseId?: string;
	readonly agent?: string;
}

interface TextContent {
	readonly type: 'text' | 'thinking' | 'reasoning_summary';
	readonly text: string;
}

export type Content = TextContent | BlobPart | OpaquePart;

export interface ContentEvent extends Observation {
	readonly kind: 'content';
	readonly role: 'user' | 'assistant';
	readonly content: Content;
	/** Absent when the Harness does not tell a progress note from an answer. */
	readonly phase?: MessagePhase;
	/** The thread that wrote the message, such as a subagent that reports to its parent. */
	readonly sender?: string;
}

/** The Harness replaced the earlier conversation of the thread by a summary. */
export interface CompactionEvent extends Observation {
	readonly kind: 'compaction';
}

interface MissingMainThread {
	readonly kind: 'missing-main-thread';
}

interface UnknownThread {
	readonly kind: 'unknown-thread';
	readonly toolUseId: string;
}

interface TranscriptGap {
	readonly kind: 'missing-transcript' | 'unknown-history-boundary' | 'unlinked-transcript';
	readonly threadId: string;
}

export type EvidenceGap = MissingMainThread | UnknownThread | TranscriptGap;

export type TraceEvent = ToolRequest | ToolCompletion | AgentEvent | ContentEvent | CompactionEvent;
export type EventId = string;

export interface Activity {
	readonly threads: readonly Thread[];
	readonly events: readonly TraceEvent[];
	readonly gaps: readonly EvidenceGap[];
}

export interface ToolActivity {
	readonly request: ToolRequest;
	readonly completions: readonly ToolCompletion[];
	/** A Fake Server supplied the same native call ID. */
	readonly dispatches: readonly Dispatch[];
	readonly mcp?: ServerTool;
}

export interface Dispatch extends ServerTool, CallRecord<JsonValue, JsonValue> {}

export interface Trace {
	readonly main?: string;
	readonly messages: readonly Message[];
	readonly reply?: string;
	readonly events: ReadonlyMap<EventId, TraceEvent>;
	readonly threads: ReadonlyMap<string, Thread>;
	readonly toolUses: ReadonlyMap<EventId, ToolActivity>;
	/** Keyed by completion event ID in observed completion order. */
	readonly executions: ReadonlyMap<EventId, ToolExecution>;
	readonly agents: ReadonlyMap<string, Thread>;
	readonly skills: readonly SkillRun[];
	readonly calls: { readonly [S in keyof Servers]: ServerCalls<S> };
	readonly dispatches: readonly Dispatch[];
	readonly gaps: readonly EvidenceGap[];
	/** Observation order within a source. Independent histories have no common clock. */
	readonly compare: (
		left: TraceEvent,
		right: TraceEvent,
	) => 'before' | 'after' | 'same' | 'unknown';
}
