import {
	Blobs,
	countReply,
	decodeLines,
	metadata,
	opaquePart,
	readAction,
} from '@ascendo/adapter/evidence';
import { settleAll } from '@ascendo/adapter/settle';
import type {
	AgentEvent,
	ContentEvent,
	EvidenceGap,
	OutputPart,
	Permission,
	Observation,
	ServerTool,
	SourcePosition,
	Thread,
	ToolRequest,
	ToolCompletion,
	TraceEvent,
} from '@ascendo/core';
import type { EvidenceSink, SessionIndex, SessionLogs } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { decode, decodeReply, type ClaudeEntry, type Reply } from './entries.ts';
import { nameCallByTool, readPathOf } from './inputs.ts';
import { recordAgent, threadOf } from './threads.ts';

interface TaskKind {
	readonly kind: 'task';
}
type TaskEntry = Extract<ClaudeEntry, TaskKind>;

interface MessageKind {
	readonly kind: 'assistant' | 'user';
}
type MessageEntry = Extract<ClaudeEntry, MessageKind>;

/** The stream interleaves threads. The on-disk histories can contain a resumed prefix. */
export async function normalize(
	{ main, log, histories }: SessionLogs,
	tools: readonly ServerTool[],
	sink: EvidenceSink,
) {
	return await claudeActivity(
		{
			main,
			log: () => decodeLines(log(), decode),
			tools,
			transcripts: histories.values().map(({ id }) => id),
			replies: () => repliesOf(histories),
		},
		sink,
	);
}

async function* repliesOf(histories: SessionLogs['histories']) {
	for (const { lines } of histories) yield* decodeLines(lines(), decodeReply);
}

/** Reads the log twice. A message can precede the start of its thread. */
export async function claudeActivity(
	{ main, log, tools, transcripts = [], replies = () => [] }: ClaudeLog,
	sink: EvidenceSink,
) {
	const index = new ThreadIndex(main);
	for await (const row of log()) index.scan(row);

	for await (const reply of replies()) if (reply !== null) index.recordReply(reply);

	const names = new Map<string, ServerTool | null>();
	for (const tool of tools) {
		const key = `mcp__${tool.server}__${tool.tool}`;
		names.set(key, names.has(key) ? null : tool);
	}

	const session = { names, blobs: new Blobs(), reads: new Map<string, string>() };
	let line = 0;
	for await (const row of log()) {
		const at: SourcePosition = { source: { kind: 'log' }, line: ++line, block: 0 };
		for (const event of rowEvents(row, at, index, session)) {
			index.recordRequest(event);
			// oxlint-disable-next-line no-await-in-loop -- the events keep their order
			await sink.event(event);
		}

		await settleAll(
			session.blobs.take().map(async ([path, bytes]) => await sink.blob(path, bytes)),
		);
	}
	return index.finish(transcripts);
}

function* rowEvents(
	row: ClaudeEntry,
	at: SourcePosition,
	index: ThreadIndex,
	session: SessionState,
) {
	switch (row.kind) {
		case 'unknown':
		case 'result':
		case 'denial':
			return;
		case 'compaction':
			yield {
				...index.recordMessage(row.origin, null, at),
				kind: 'compaction',
			} satisfies TraceEvent;
			return;
		case 'task': {
			const task = index.recordTask(row.origin, row.taskId, at);
			if (typeof task !== 'undefined') yield task;

			const report = index.reportOf(row, { ...at, block: 1 });
			if (typeof report !== 'undefined') yield report;
			return;
		}
		case 'assistant':
		case 'user':
			yield* messageEvents(row, index.recordMessage(row.origin, row.message.id, at), {
				...session,
				index,
			});
	}
}

/** What the messages of a session share. */
interface SessionState {
	readonly names: ReadonlyMap<string, ServerTool | null>;
	readonly blobs: Blobs;
	/** The path of each read by its tool use ID. */
	readonly reads: Map<string, string>;
}

interface IndexedSession extends SessionState {
	readonly index: ThreadIndex;
}

function* messageEvents(
	{ kind: role, message: { id, content }, origin }: MessageEntry,
	position: Observation,
	{ names, blobs, reads, index }: IndexedSession,
) {
	const phase = role === 'assistant' ? index.phaseOf(id, origin.aborted === true) : {};

	if (typeof content === 'string') {
		yield {
			...position,
			kind: 'content' as const,
			role,
			content: { type: 'text' as const, text: content },
		};
		return;
	}

	for (const [block, part] of content.entries()) {
		const source = { ...position, position: { ...position.position, block } };

		switch (part.type) {
			case 'tool_use': {
				const request: Writable<ToolRequest> = {
					...source,
					kind: 'request',
					format: 'json',
					name: part.name,
					toolUseId: part.id,
					input: part.input,
				};
				const mcp = names.get(part.name);
				if (typeof mcp !== 'undefined' && mcp !== null) request.mcp = mcp;

				const path = readPathOf(part.name, part.input);
				if (typeof path === 'string') {
					request.actions = [readAction(path)];
					reads.set(part.id, path);
				}

				yield request;
				break;
			}
			case 'tool_result': {
				const completion: Writable<ToolCompletion> = {
					...source,
					kind: 'completion',
					toolUseId: part.tool_use_id,
					success: part.is_error !== true,
				};
				const permission = index.permissionOf(part.tool_use_id, origin.tool_result_meta);
				if (typeof permission !== 'undefined') completion.permission = permission;
				if (wasInterrupted(origin.tool_use_result)) completion.interrupted = true;
				if (typeof part.content !== 'undefined') {
					completion.output = resultParts(
						part.content,
						blobs,
						reads.get(part.tool_use_id),
					);
				}
				yield completion;
				break;
			}

			case 'unknown':
				yield {
					...source,
					kind: 'content' as const,
					role,
					content: opaquePart(part.value),
				};
				break;
			case 'image':
			case 'document':
				yield {
					...source,
					kind: 'content' as const,
					role,
					content: blobOf(part, blobs),
				};
				break;
			case 'text':
				yield {
					...source,
					kind: 'content' as const,
					role,
					...phase,
					content: { type: 'text' as const, text: part.text },
				};
				break;
			case 'thinking':
				// The provider hides most reasoning. An empty block tells nothing.
				if (part.thinking === '') break;
				yield {
					...source,
					kind: 'content' as const,
					role,
					content: { type: 'thinking' as const, text: part.thinking },
				};
				break;
		}
	}
}

function wasInterrupted(result: MessageEntry['origin']['tool_use_result']) {
	return (
		typeof result === 'object' &&
		result !== null &&
		'interrupted' in result &&
		result.interrupted === true
	);
}

type ContentBlock = Exclude<MessageEntry['message']['content'], string>[number];

interface ToolResultType {
	readonly type: 'tool_result';
}
type ToolResult = Extract<ContentBlock, ToolResultType>;

type ResultContent = Exclude<ToolResult['content'], undefined>;

function resultParts(content: ResultContent, blobs: Blobs, file: string | undefined) {
	return typeof content === 'string'
		? [{ type: 'text' as const, text: content }]
		: content.map(part => resultPart(part, blobs, file));
}

function resultPart(
	part: Exclude<ResultContent, string>[number],
	blobs: Blobs,
	file: string | undefined,
): OutputPart {
	switch (part.type) {
		case 'text':
			return { type: 'text', text: part.text };
		case 'tool_reference':
			return { type: 'structured', value: { tool: part.tool_name } };
		case 'resource_link':
			return { type: 'structured', value: part };
		case 'image':
		case 'document':
			return blobOf(part, blobs, file);
		case 'unknown':
			return opaquePart(part.value);
	}
}

interface FileType {
	readonly type: 'document' | 'image';
}
type FileBlock = Extract<ContentBlock, FileType>;

/** Only a read names the file that it returns. */
function blobOf(block: FileBlock, blobs: Blobs, file?: string) {
	const { title, source } = block;
	return source.type === 'unknown'
		? opaquePart({ ...block, title: title ?? null, source: source.value })
		: blobs.add({ data: source.data, mediaType: source.media_type, file: file ?? title });
}

/** The fields that place a row in a thread. Only a message can name its agent. */
interface SpokenOrigin extends Partial<Pick<MessageEntry['origin'], 'agent_id' | 'subagent_type'>> {
	readonly type: string;
	readonly parent_tool_use_id?: string | null | undefined;
	readonly timestamp?: string | null | undefined;
}

interface ClaudeLog {
	readonly main: string | undefined;
	readonly log: () => AsyncIterable<ClaudeEntry> | Iterable<ClaudeEntry>;
	readonly tools: readonly ServerTool[];
	readonly transcripts?: Iterable<string>;
	/** The replies in the histories of every thread. */
	readonly replies?: () => AsyncIterable<Reply | null> | Iterable<Reply | null>;
}

class ThreadIndex {
	readonly #main: ClaudeLog['main'];
	readonly #threads = new Map<string, Writable<Thread>>();
	readonly #agents = new Map<string, string>();
	readonly #launches = new Map<string, TaskEntry['origin']>();
	/** The agent calls and the thread of each request by its tool use ID. */
	readonly #requests = new Map<string, Pick<Thread, 'parentId' | 'agent'>>();
	/** The final state of each reply by its message ID. */
	readonly #replies = new Map<string, Reply>();
	/** The thread of each message that this session wrote. A history can also hold older ones. */
	readonly #writers = new Map<string, Writable<Thread>>();
	/** Why each denied call did not run by its tool use ID. */
	readonly #denied = new Map<string, Permission>();
	readonly #gaps: EvidenceGap[] = [];

	constructor(main: ClaudeLog['main']) {
		this.#main = main;
		if (typeof main === 'string') this.#threads.set(main, { id: main });
		else this.#gaps.push({ kind: 'missing-main-thread' });
	}

	/** Every row must pass before the first event. */
	scan(row: ClaudeEntry) {
		switch (row.kind) {
			case 'unknown':
				return;
			case 'result':
				// The result lists every denial. It gives no reason.
				for (const id of row.denied) this.#denied.getOrInsert(id, { decision: 'denied' });
				return;
			case 'denial': {
				const {
					tool_use_id: id,
					decision_reason_type: by,
					decision_reason: reason,
				} = row.denial;
				this.#denied.set(id, { decision: 'denied', ...metadata({ by, reason }) });
				return;
			}
			case 'task':
				if (row.origin.subtype === 'task_started') recordLaunch(this.#launches, row);
				break;
			case 'assistant':
			case 'user':
			case 'compaction':
				break;
		}
		recordAgent(this.#agents, row.origin);
	}

	/** Claude writes one line for each block of a reply. The last one is final. */
	recordReply(reply: Reply) {
		this.#replies.set(reply.id, reply);
	}

	permissionOf(toolUseId: string, decisions: MessageEntry['origin']['tool_result_meta']) {
		const denied = this.#denied.get(toolUseId);
		if (typeof denied !== 'undefined') return denied;

		const decided = decisions?.find(({ id }) => id === toolUseId);
		const own = decided?.permission_decision;
		if (own?.decision !== 'accept') return;
		return {
			decision: 'allowed',
			...metadata({ by: own.reason_type }),
		} satisfies Permission;
	}

	phaseOf(messageId: string | null | undefined, aborted: boolean) {
		if (aborted) return { phase: 'partial_answer' as const };

		if (typeof messageId !== 'string') return {};

		const reply = this.#replies.get(messageId);
		if (typeof reply === 'undefined') return {};

		const { stop_reason: reason } = reply;
		if (typeof reason !== 'string') return {};
		switch (reason) {
			case 'end_turn':
				return { phase: 'final_answer' as const };
			case 'tool_use':
				return { phase: 'commentary' as const };
			case 'max_tokens':
				return { phase: 'partial_answer' as const };
			default:
				return {};
		}
	}

	/** The report of a foreground subagent is the output of its call. */
	reportOf(
		{ taskId, origin: { handback_report: report, tool_use_id: call, timestamp } }: TaskEntry,
		at: SourcePosition,
	) {
		if (typeof report?.text !== 'string' || typeof call !== 'string') return;

		const request = this.#requests.get(call);
		return {
			position: at,
			...metadata({ threadId: request?.parentId, timestamp }),
			kind: 'content',
			role: 'user',
			sender: taskId,
			content: { type: 'text', text: report.text },
		} satisfies ContentEvent;
	}

	/** Only a request that a thread names tells more about that thread. */
	recordRequest(event: TraceEvent) {
		if (event.kind !== 'request') return;

		const { toolUseId, threadId, name, input } = event;
		const call = nameCallByTool(name, input);
		this.#requests.getOrInsert(
			toolUseId,
			metadata({ parentId: threadId, agent: call?.kind === 'agent' ? call.name : null }),
		);
	}

	recordMessage(
		value: SpokenOrigin,
		messageId: MessageEntry['message']['id'],
		at: SourcePosition,
	) {
		const parent = value.parent_tool_use_id;
		const threadId = threadOf(value, this.#agents, this.#main);
		const position: Observation = {
			position: at,
			...metadata({
				threadId,
				parentToolUseId: parent,
				messageId,
				timestamp: value.timestamp,
			}),
		};

		if (typeof threadId === 'string') {
			const thread: Writable<Thread> = this.#threads.getOrInsert(threadId, { id: threadId });
			if (typeof parent === 'string') thread.parentToolUseId ??= parent;
			if (typeof value.subagent_type === 'string') thread.agent ??= value.subagent_type;
			if (typeof messageId === 'string') this.#writers.set(messageId, thread);
		} else if (typeof parent === 'string') {
			this.#gaps.push({ kind: 'unknown-thread', toolUseId: parent });
		}

		return position;
	}

	recordTask(value: TaskEntry['origin'], id: TaskEntry['taskId'], at: SourcePosition) {
		if (
			!this.#threads.has(id) &&
			value.task_type !== 'local_agent' &&
			typeof value.subagent_type !== 'string' &&
			typeof value.spawn_depth !== 'number'
		) {
			return;
		}

		const launch = this.#launches.get(id);
		const phase = taskPhase(value, launch);
		if (typeof phase === 'undefined') return;

		const thread: Writable<Thread> = this.#threads.getOrInsert(id, { id });
		Object.assign(
			thread,
			metadata({
				agent: value.subagent_type,
				parentId: value.parent_task_id,
				task: value.description,
			}),
		);
		if (typeof launch?.tool_use_id === 'string') {
			thread.parentToolUseId = launch.tool_use_id;
		} else if (typeof value.tool_use_id === 'string') {
			thread.parentToolUseId ??= value.tool_use_id;
		}

		return {
			position: at,
			nativePhase: value.status ?? value.subtype,
			kind: 'agent',
			phase,
			agentId: id,
			threadId: id,
			...metadata({
				runId: value.run_id,
				toolUseId: value.tool_use_id,
				agent: thread.agent,
			}),
		} satisfies AgentEvent;
	}

	finish(transcripts: Iterable<string>) {
		for (const thread of this.#threads.values()) {
			if (typeof thread.parentToolUseId !== 'string') continue;

			const { parentId, agent } = this.#requests.get(thread.parentToolUseId) ?? {};
			if (typeof parentId === 'string') thread.parentId ??= parentId;
			if (typeof agent === 'string') thread.agent ??= agent;
		}

		for (const [id, thread] of this.#writers) {
			const reply = this.#replies.get(id);
			if (typeof reply === 'undefined') continue;

			const { model, usage, effort } = reply;
			countReply(thread, {
				model,
				tokens: {
					inputTokens: usage.input_tokens,
					outputTokens: usage.output_tokens,
					cacheReadInputTokens: usage.cache_read_input_tokens,
					cacheCreationInputTokens: usage.cache_creation_input_tokens,
				},
				reasoningTokens: usage.output_tokens_details?.thinking_tokens,
				effort,
			});
		}

		for (const id of transcripts) {
			if (!this.#threads.has(id)) {
				this.#gaps.push({ kind: 'unlinked-transcript', threadId: id });
			}
		}

		return {
			threads: this.#threads.values().toArray(),
			gaps: this.#gaps,
		} satisfies SessionIndex;
	}
}

/** Run IDs sort by launch order within a task. Keep the log itself in emission order. */
function recordLaunch(launches: Map<string, TaskEntry['origin']>, { taskId, origin }: TaskEntry) {
	const first = launches.getOrInsert(taskId, origin);
	if (
		typeof origin.run_id === 'string' &&
		typeof first.run_id === 'string' &&
		origin.run_id < first.run_id
	) {
		launches.set(taskId, origin);
	}
}

function taskPhase(task: TaskEntry['origin'], launch: TaskEntry['origin'] | undefined) {
	if (task.subtype === 'task_notification') {
		if (typeof task.status !== 'string') return;
		switch (task.status) {
			case 'completed':
			case 'stopped':
			case 'failed':
				return task.status;
			default:
				return;
		}
	}

	if (typeof task.run_id === 'string' && typeof launch?.run_id === 'string') {
		return task.run_id === launch.run_id ? 'started' : 'resumed';
	}

	// Older logs can identify a new dispatch even when they omit the run ID.
	if (typeof task.tool_use_id === 'string' && typeof launch?.tool_use_id === 'string') {
		return task.tool_use_id === launch.tool_use_id ? 'started' : 'resumed';
	}
	return 'started';
}
