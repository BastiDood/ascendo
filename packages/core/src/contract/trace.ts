import type { Except } from 'type-fest';

import type { CallRecord } from './tool.ts';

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

export interface TextPart {
	readonly type: 'text';
	readonly text: string;
}

export interface StructuredPart {
	readonly type: 'structured';
	readonly value: unknown;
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

/**
 * The place of a step in the Session. The numbers of one agent are comparable. A comparison across
 * agents proves nothing. Only `before` of the trace does.
 */
export interface Order {
	/**
	 * When the agent requested, received, or wrote the step. For an operation inside a script, it is when
	 * the operation started.
	 */
	readonly start: number;
	/**
	 * When the agent had the result. For an operation inside a script, it is when the operation ended.
	 * Absent when the agent never got the final result.
	 */
	readonly end?: number;
}

interface StepBase {
	readonly order: Order;
	/** Absent when the Harness does not tell which agent took the step. */
	readonly agentId?: string;
	/** The reply of the model that this step is a part of. */
	readonly replyId?: string;
	/** The Harness took the step back and replaced it. */
	readonly withdrawn?: true;
}

// Every time below is an ISO time in UTC. Each is absent when the Harness does not report it.

interface Written {
	/** When the model began it. */
	readonly writingStartedAt?: string;
	/** When the model had finished it. */
	readonly writtenAt?: string;
}

/** A message can wait while the agent works. `queuedAt` is never later than `receivedAt`. */
interface Received {
	/** When the message began to wait. The agent did not know of it yet. */
	readonly queuedAt?: string;
	/** When the agent got it. */
	readonly receivedAt?: string;
}

export type ReplyPhase = 'commentary' | 'partial_answer' | 'final_answer';

/** A text from the model. */
export interface ReplyStep extends StepBase, Written {
	readonly type: 'message';
	readonly from: 'assistant';
	readonly text: string;
	/** Absent when the Harness does not tell a progress note from an answer. */
	readonly phase?: ReplyPhase;
	/** The Harness marked the message as an error. */
	readonly error?: string;
}

/** The prompt or a text that the Harness wrote itself, such as the body of a skill or a notification. */
export interface InputStep extends StepBase, Received {
	readonly type: 'message';
	readonly from: 'user' | 'harness';
	readonly text: string;
}

/** A text that the Harness adds to the instructions of the model, such as its list of skills. */
export interface SystemStep extends StepBase {
	readonly type: 'message';
	readonly from: 'system';
	/** What the Harness calls the text, such as `skill_listing`. */
	readonly label: string;
	readonly text: string;
	readonly receivedAt?: string;
}

/** A text from another agent, such as its task or its report. */
export interface AgentMessageStep extends StepBase, Received {
	readonly type: 'message';
	readonly from: 'agent';
	readonly senderId: string;
	readonly text: string;
}

export type MessageStep = ReplyStep | InputStep | SystemStep | AgentMessageStep;

export interface ThinkingStep extends StepBase, Written {
	readonly type: 'thinking';
	readonly text: string;
	/** The provider shows only a summary of the reasoning. */
	readonly summary?: true;
}

interface AttachmentBase extends StepBase {
	readonly type: 'attachment';
	readonly file: BlobPart | OpaquePart;
}

export interface WrittenAttachmentStep extends AttachmentBase, Written {
	readonly from: 'assistant';
}

export interface ReceivedAttachmentStep extends AttachmentBase, Received {
	readonly from: 'user' | 'harness';
}

/** A file or an unknown block beside the texts of a message. */
export type AttachmentStep = WrittenAttachmentStep | ReceivedAttachmentStep;

/** What a Fake Server received and returned. */
export type ServerCall = Except<CallRecord<unknown, unknown>, 'threadId' | 'toolUseId'>;

/**
 * One tool call from the request to the result. Its times follow `writingStartedAt`, `requestedAt`,
 * `startedAt`, `endedAt`, and `returnedAt`. Only an operation that goes on after its first output ends after `returnedAt`.
 */
export interface ToolStep extends StepBase {
	readonly type: 'tool';
	readonly id: string;
	/** The name that the Harness gives the tool. */
	readonly name: string;
	readonly namespace?: string;
	readonly mcp?: ServerTool;
	/** The agent asked for the call itself. Absent for an operation inside one of its scripts. */
	readonly requested?: true;
	readonly input?: unknown;
	/** The format of a requested input. */
	readonly format?: 'json' | 'text' | 'invalid-json';
	/** The JSON text of the input where the Harness keeps it. */
	readonly inputText?: string;
	/** The files that the Harness reported as read. Workspace paths are relative POSIX paths. */
	readonly reads?: readonly string[];
	/** The Harness told that the operation ended. A text for the agent alone can be a rejection. */
	readonly completed?: true;
	readonly success?: boolean;
	readonly status?: string;
	readonly exitCode?: number;
	readonly output?: readonly OutputPart[];
	/** What the agent got back. Present only when the Harness reports it apart from `output`. */
	readonly shown?: readonly OutputPart[];
	/**
	 * What the Harness tells of the result beyond the output, such as the lines of a read. Its shape depends
	 * on the Harness and the tool. It leaves out what `output` already holds.
	 */
	readonly details?: unknown;
	/** The Harness cut the middle out of the output. What it lacks can still have been there. */
	readonly truncated?: true;
	/** Something cut the operation off. */
	readonly interrupted?: true;
	/** Absent when the Harness does not tell a refusal from a failure. */
	readonly permission?: Permission;
	/** When the model began the request. */
	readonly writingStartedAt?: string;
	/** When the model had written the request. */
	readonly requestedAt?: string;
	/** When the operation itself started. */
	readonly startedAt?: string;
	/** When the operation itself ended. The agent did not have the result yet. */
	readonly endedAt?: string;
	/** When the agent got the result or the first part of it. */
	readonly returnedAt?: string;
	/** Present only for a tool of a Fake Server that got the call. */
	readonly call?: ServerCall;
}

/** The Harness replaced the earlier conversation of the agent by a summary. */
export interface CompactionStep extends StepBase {
	readonly type: 'compaction';
	readonly startedAt?: string;
	/** When the summary was in place. */
	readonly compactedAt?: string;
}

export type Step = MessageStep | ThinkingStep | AttachmentStep | ToolStep | CompactionStep;

/** A skill of a plugin under test has its `plugin`. Any other has the name as the Harness wrote it. */
export interface SkillRun {
	readonly plugin?: string;
	readonly name: string;
}

/** What an agent knew of the others from the step `order` on: the last known step of each by its ID. */
export interface Horizon {
	readonly order: number;
	readonly agents: Readonly<Record<string, number>>;
}

/** One call of the model. Each of its steps has its ID as `replyId`. */
export interface Reply {
	readonly id: string;
	readonly model: string;
	readonly usage: TokenUsage;
	/** The part of the output tokens that went into reasoning. */
	readonly reasoningTokens?: number;
	readonly effort?: string;
	/** Why the model stopped in the words of the provider, such as `tool_use` or `max_tokens`. */
	readonly stopReason?: string;
	/** When the Harness called the model. The model knew nothing that came later. */
	readonly calledAt?: string;
	/** The skill, the plugin, and the agent that the Harness credits for the reply. */
	readonly skill?: string;
	readonly plugin?: string;
	readonly agent?: string;
}

/** A time in which the agent worked without a pause. An agent can go on after its end. */
export interface Period {
	/** When the agent began to wait for its start. */
	readonly queuedAt?: string;
	readonly startedAt?: string;
	/** Absent when the Harness reported no end. */
	readonly endedAt?: string;
	readonly status?: AgentStatus;
	/** Why the period ended in the words of the Harness. */
	readonly reason?: string;
}

export type AgentStatus = 'completed' | 'failed' | 'stopped' | 'interrupted';

/** An agent without its steps. */
export interface AgentInfo {
	readonly id: string;
	/** The name that selects the agent, such as `general-purpose` or `<plugin>:<agent>`. */
	readonly name?: string;
	readonly parentId?: string;
	/** The ID of the tool step of the parent that started the agent. */
	readonly startedBy?: string;
	readonly path?: string;
	readonly forkedFrom?: string;
	/** The model that the agent started with. Each reply names its own. */
	readonly model?: string;
	/** The last reasoning effort that the model got. */
	readonly effort?: string;
	/** What the Harness or the parent calls the work of the agent. */
	readonly task?: string;
	readonly status?: AgentStatus;
	readonly periods?: readonly Period[];
	/** The tokens of the agent in this Session by model. A continued conversation counts only its new part. */
	readonly usage?: Readonly<Record<string, TokenUsage>>;
	/** The part of the output tokens that went into reasoning. */
	readonly reasoningTokens?: number;
	/** The replies of the model behind `usage` in their order. */
	readonly replies?: readonly Reply[];
	/** Each run of a skill. */
	readonly skills: readonly SkillRun[];
	readonly horizons: readonly Horizon[];
}

export interface Agent extends AgentInfo {
	/** The steps of this agent. They are the same objects as in the transcript of the trace. */
	readonly transcript: readonly Step[];
}

interface MissingMainAgent {
	readonly kind: 'missing-main-agent';
}

interface UnknownAgent {
	readonly kind: 'unknown-agent';
	readonly toolUseId: string;
}

interface TranscriptGap {
	readonly kind: 'missing-transcript' | 'unknown-history-boundary' | 'unlinked-transcript';
	readonly agentId: string;
}

export type EvidenceGap = MissingMainAgent | UnknownAgent | TranscriptGap;

/** How the Session went as a whole. */
export interface SessionInfo {
	/** The errors that ended the Session. Empty for a completed one. */
	readonly errors: readonly string[];
	/** How the Session ended in the words of the Harness, such as `success` or `error_max_turns`. */
	readonly outcome?: string;
	/** The model of the main agent. */
	readonly model?: string;
	/** The round trips of the main agent. */
	readonly turns?: number;
	readonly durationMs?: number;
	/** The wait for the first token of the first reply. */
	readonly firstTokenMs?: number;
	/** The tokens that the context of the model holds. */
	readonly contextWindow?: number;
	readonly costUsd?: number;
	/** The tokens of all agents by model. */
	readonly usage?: Readonly<Record<string, TokenUsage>>;
}

export interface Trace {
	readonly session: SessionInfo;
	/** The ID of the agent that got the prompt. */
	readonly main?: string;
	/** Every step of every agent in one reading order. */
	readonly transcript: readonly Step[];
	/** Every agent by its ID, the main one included. */
	readonly agents: ReadonlyMap<string, Agent>;
	/** The final answer of the main agent. */
	readonly reply?: string;
	readonly gaps: readonly EvidenceGap[];
	/**
	 * Whether the result of `a` could have influenced `b`: its agent had the result of `a` when it
	 * started `b`, or it learned of it through the start of an agent or a message. Two steps without
	 * such a link are unordered. Then `before` is false both ways.
	 */
	readonly before: (a: Step, b: Step) => boolean;
}
