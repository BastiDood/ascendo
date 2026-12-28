import type {
	BlobPart,
	OpaquePart,
	OutputPart,
	Period,
	Permission,
	Reply,
	ReplyPhase,
	ServerTool,
	TokenUsage,
} from '#contract/trace.ts';

/** One native thread of the harness. Each agent has one. */
export interface Thread {
	readonly id: string;
	readonly parentId?: string;
	readonly parentToolUseId?: string;
	readonly agent?: string;
	readonly path?: string;
	readonly forkedFrom?: string;
	readonly effort?: string;
	readonly task?: string;
	readonly model?: string;
	/** By model. */
	readonly usage?: ReadonlyMap<string, TokenUsage>;
	readonly reasoningTokens?: number;
	readonly replies?: readonly Reply[];
	readonly periods?: readonly Period[];
}

interface RecordBase {
	readonly threadId?: string;
	readonly messageId?: string;
	/**
	 * When the agent wrote or got this as an ISO time in UTC. It places the record among those of the other
	 * threads. For the report of an operation, it is the time of the report.
	 */
	readonly timestamp?: string;
	/** The harness took this back and replaced it. */
	readonly withdrawn?: true;
}

interface JsonInput {
	readonly format: 'json';
	readonly input: unknown;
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

interface RequestIdentity extends RecordBase {
	readonly kind: 'request';
	readonly toolUseId: string;
	readonly name: string;
	readonly namespace?: string;
	readonly reads?: readonly string[];
	readonly mcp?: ServerTool;
	/** When the model began the request. */
	readonly writingStartedAt?: string;
	/** When the operation itself started. Its report can tell it instead. */
	readonly startedAt?: string;
	/**
	 * The call sends a message to another agent. A `thread` record with the ID of the call names the agent
	 * where the harness tells it.
	 */
	readonly sends?: true;
	/**
	 * The call only runs other calls. Each of them has a record of its own unless the outcome of the agent is
	 * `unrecorded`. What the input says about a path then matters only in those records.
	 */
	readonly relays?: true;
}

interface JsonRequest extends RequestIdentity, JsonInput {}
interface TextRequest extends RequestIdentity, TextInput {}
interface InvalidJsonRequest extends RequestIdentity, InvalidJsonInput {}

/** The model asked for a tool. */
export type ToolRequest = JsonRequest | TextRequest | InvalidJsonRequest;

/**
 * The report of an operation has a `name`. What the model got back has none. A harness can give either
 * or both for one call.
 */
export interface ToolCompletion extends RecordBase {
	readonly kind: 'completion';
	readonly toolUseId: string;
	readonly name?: string;
	readonly mcp?: ServerTool;
	readonly input?: unknown;
	readonly reads?: readonly string[];
	/** Absent when the harness reported no output. */
	readonly output?: readonly OutputPart[];
	/** Absent when there is output without evidence of success or failure. */
	readonly success?: boolean;
	readonly status?: string;
	readonly exitCode?: number;
	readonly permission?: Permission;
	/** What the harness tells of the result beyond the output. */
	readonly details?: unknown;
	readonly truncated?: true;
	readonly interrupted?: true;
	/** ISO times of the operation itself. Only its report has them. */
	readonly startedAt?: string;
	readonly endedAt?: string;
}

interface TextContent {
	readonly type: 'text' | 'thinking' | 'reasoning_summary';
	readonly text: string;
}

export type Content = TextContent | BlobPart | OpaquePart;

/** One block of a message. */
export interface ContentRecord extends RecordBase {
	readonly kind: 'content';
	readonly role: 'user' | 'assistant';
	readonly content: Content;
	readonly phase?: ReplyPhase;
	readonly error?: string;
	/** The harness confirmed that this is the prompt of the thread. */
	readonly prompt?: true;
	/** When the model began the block. */
	readonly writingStartedAt?: string;
	/** When the message began to wait for the agent. */
	readonly queuedAt?: string;
	/** The thread or the background task that wrote the message as the harness names it. */
	readonly sender?: string;
	/** The message tells that the call with this ID ended after it had returned. */
	readonly ends?: string;
}

/**
 * A thread started, got a message, or ended. `threadId` is the thread that reports it. `toolUseId` is the
 * call that started the thread or sent the message.
 */
export interface ThreadRecord extends RecordBase {
	readonly kind: 'thread';
	readonly childId: string;
	/** The model that the thread started with. */
	readonly model?: string;
	readonly phase: 'started' | 'messaged' | 'completed' | 'failed' | 'stopped' | 'interrupted';
	readonly toolUseId?: string;
}

export interface CompactionRecord extends RecordBase {
	readonly kind: 'compaction';
	readonly startedAt?: string;
}

/** A text that the harness adds to the instructions of the model. */
export interface SystemRecord extends RecordBase {
	readonly kind: 'system';
	/** What the harness calls the text. */
	readonly label: string;
	readonly text: string;
}

/** The harness ran the hooks of the plugins for an event. */
export interface HookRecord extends RecordBase {
	readonly kind: 'hook';
	readonly event: string;
}

/**
 * A call that no thread made: a shell command that a skill embeds or a tool call of the agent of a hook.
 * It is no step of the transcript.
 */
export interface HiddenCallRecord extends RecordBase {
	readonly kind: 'hidden';
	readonly input?: unknown;
	readonly output?: unknown;
}

/**
 * One piece of a session as the harness reports it. The Runner joins the pieces of a tool call into
 * one step and orders the threads by time. The records of one thread come in their own order.
 */
export type SessionRecord =
	| ToolRequest
	| ToolCompletion
	| ContentRecord
	| ThreadRecord
	| CompactionRecord
	| SystemRecord
	| HookRecord
	| HiddenCallRecord;
