import type { JsonValue } from 'type-fest';

import type { Message, ServerCalls, SkillRun } from './grade.ts';
import type { Runtime, Runtimes } from './runtimes.ts';
import type { Servers, Register } from './servers.ts';
import type { CallRecord } from './tool.ts';

export interface NativeTranscript<Entry> {
	readonly id: string;
	/** Omitted when the transcript itself gives no reliable inherited boundary. */
	readonly inherited?: number;
	readonly read: () => Promise<readonly Entry[]>;
}

export interface NativeSources<Entry> {
	readonly read: (position: SourcePosition) => Promise<Entry>;
	readonly main?: string;
	readonly log: () => Promise<readonly Entry[]>;
	readonly transcripts: ReadonlyMap<string, NativeTranscript<Entry>>;
}

interface NamedRuntime<R extends Runtime> {
	readonly runtime: R;
}

interface SuiteHarness<H> {
	readonly config: { readonly harness: H };
}

type RuntimeOf<H> = H extends readonly (infer Item)[]
	? RuntimeOf<Item>
	: H extends NamedRuntime<infer R>
		? R
		: Runtime;
type Selected = Register extends SuiteHarness<infer H> ? RuntimeOf<H> : Runtime;

interface NativeFor<R extends Runtime>
	extends NativeSources<R extends keyof Runtimes ? Runtimes[R] : JsonValue>, NamedRuntime<R> {}

export type NativeEvidence = NativeEvidenceFor<Selected>;
export type NativeEvidenceFor<Selection extends Runtime> = {
	readonly [R in Selection]: NativeFor<R>;
}[Selection];

export interface ServerTool {
	readonly server: string;
	readonly tool: string;
}

export interface Thread {
	readonly id: string;
	readonly parentId?: string;
	readonly parentToolUseId?: string;
	readonly agent?: string;
	readonly path?: string;
	readonly forkedFrom?: string;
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
	/** One SDK stream or one native history. Positions compare only within this source. */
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
	/** Native item times in milliseconds. They do not define source order. */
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

export interface ToolCompletion extends Observation {
	readonly kind: 'completion';
	readonly actions?: readonly ToolAction[];
	readonly toolUseId: string;
	readonly output?: JsonValue;
	/** The native result when supplied separately from the model-facing output. */
	readonly nativeResult?: JsonValue;
	/** Absent when there is output without evidence of success or failure. */
	readonly success?: boolean;
	readonly status?: string;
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

interface NativeContent {
	readonly type: 'native';
	readonly value: JsonValue;
}

export type Content = TextContent | NativeContent;

export interface ContentEvent extends Observation {
	readonly kind: 'content';
	readonly role: 'user' | 'assistant';
	readonly content: Content;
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

export type TraceEvent = ToolRequest | ToolCompletion | AgentEvent | ContentEvent;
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
