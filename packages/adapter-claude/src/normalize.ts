import { Blobs, decodeLines, metadata, opaquePart, readAction } from '@ascendo/adapter/evidence';
import type {
	AgentEvent,
	EvidenceGap,
	OutputPart,
	Observation,
	ServerTool,
	SourcePosition,
	Thread,
	ToolRequest,
	ToolCompletion,
	TraceEvent,
} from '@ascendo/core';
import type { SessionLogs } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { decode, type ClaudeEntry } from './entries.ts';
import { nameCallByTool, readPathOf } from './inputs.ts';
import { agentsByDispatch, threadOf } from './threads.ts';

interface TaskKind {
	readonly kind: 'task';
}
type TaskEntry = Extract<ClaudeEntry, TaskKind>;

interface MessageKind {
	readonly kind: 'assistant' | 'user';
}
type MessageEntry = Extract<ClaudeEntry, MessageKind>;

/** The stream interleaves threads. The on-disk histories can contain a resumed prefix. */
export function normalize({ main, log, histories }: SessionLogs, tools: readonly ServerTool[]) {
	return claudeActivity({
		main,
		log: decodeLines(log, decode),
		tools,
		transcripts: histories.values().map(({ id }) => id),
	});
}

export function claudeActivity({ main, log, tools, transcripts = [] }: ClaudeLog) {
	const index = new ThreadIndex({ main, log });
	const names = new Map<string, ServerTool | null>();
	for (const tool of tools) {
		const key = `mcp__${tool.server}__${tool.tool}`;
		names.set(key, names.has(key) ? null : tool);
	}

	const events: TraceEvent[] = [];
	const session = { names, blobs: new Blobs(), reads: new Map<string, string>() };
	for (const [offset, row] of log.entries()) {
		if (row.kind === 'unknown') continue;

		const at: SourcePosition = { source: { kind: 'log' }, line: offset + 1, block: 0 };

		if (row.kind === 'task') {
			const task = index.recordTask(row.origin, row.taskId, at);
			if (typeof task !== 'undefined') events.push(task);
			continue;
		}

		const observation = index.recordMessage(row.origin, row.message.id, at);
		for (const event of messageEvents(row, observation, session)) events.push(event);
	}

	return { ...index.finish(events, transcripts), blobs: session.blobs.files };
}

/** What the messages of a session share. */
interface SessionState {
	readonly names: ReadonlyMap<string, ServerTool | null>;
	readonly blobs: Blobs;
	/** The path of each read by its tool use ID. */
	readonly reads: Map<string, string>;
}

function* messageEvents(
	{ kind: role, message: { content } }: MessageEntry,
	position: Observation,
	{ names, blobs, reads }: SessionState,
) {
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
					content: { type: 'text' as const, text: part.text },
				};
				break;
			case 'thinking':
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

interface ClaudeLog {
	readonly main: string | undefined;
	readonly log: readonly ClaudeEntry[];
	readonly tools: readonly ServerTool[];
	readonly transcripts?: Iterable<string>;
}

class ThreadIndex {
	readonly #main: ClaudeLog['main'];
	readonly #threads = new Map<string, Writable<Thread>>();
	readonly #agents: ReadonlyMap<string, string>;
	readonly #launches;
	readonly #gaps: EvidenceGap[] = [];

	constructor({ main, log }: Pick<ClaudeLog, 'main' | 'log'>) {
		this.#main = main;
		if (typeof main === 'string') this.#threads.set(main, { id: main });
		else this.#gaps.push({ kind: 'missing-main-thread' });

		this.#launches = taskLaunches(log);
		this.#agents = agentsByDispatch(
			log
				.values()
				.filter(row => row.kind !== 'unknown')
				.map(({ origin }) => origin),
		);
	}

	recordMessage(
		value: MessageEntry['origin'],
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
			metadata({ agent: value.subagent_type, parentId: value.parent_task_id }),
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

	finish(events: readonly TraceEvent[], transcripts: Iterable<string>) {
		const children = new Map<string, Writable<Thread>>();
		for (const thread of this.#threads.values()) {
			if (typeof thread.parentToolUseId === 'string') {
				children.set(thread.parentToolUseId, thread);
			}
		}

		for (const request of events) {
			if (request.kind !== 'request') continue;

			const thread = children.get(request.toolUseId);
			if (typeof thread === 'undefined') continue;
			if (typeof request.threadId === 'string') thread.parentId ??= request.threadId;

			const call = nameCallByTool(request.name, request.input);
			if (call?.kind === 'agent') thread.agent ??= call.name;
		}

		for (const id of transcripts) {
			if (!this.#threads.has(id)) {
				this.#gaps.push({ kind: 'unlinked-transcript', threadId: id });
			}
		}

		return { threads: this.#threads.values().toArray(), events, gaps: this.#gaps };
	}
}

/** Run IDs sort by launch order within a task. Keep the log itself in emission order. */
function taskLaunches(log: ClaudeLog['log']) {
	const launches = new Map<string, TaskEntry['origin']>();
	for (const row of log) {
		if (row.kind !== 'task' || row.origin.subtype !== 'task_started') continue;

		const { taskId, origin } = row;
		const first = launches.getOrInsert(taskId, origin);
		if (
			typeof origin.run_id === 'string' &&
			typeof first.run_id === 'string' &&
			origin.run_id < first.run_id
		) {
			launches.set(taskId, origin);
		}
	}

	return launches;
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
