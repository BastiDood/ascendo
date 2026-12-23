import {
	Blobs,
	countReply,
	decodeLines,
	endPeriod,
	metadata,
	opaquePart,
	readPath,
	startPeriod,
	type ThreadDraft,
} from '@ascendo/adapter/evidence';
import { settleAll } from '@ascendo/adapter/settle';
import type { EvidenceGap, OutputPart, Period, Permission, ServerTool } from '@ascendo/core';
import type {
	EvidenceSink,
	SessionIndex,
	SessionLogs,
	SessionRecord,
	Thread,
	ThreadRecord,
	ToolCompletion,
	ToolRequest,
} from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { decode, decodeFact, type ClaudeEntry, type Fact } from './entries.ts';
import { nameCallByTool, readPathOf } from './inputs.ts';
import { recordAgent, threadOf } from './threads.ts';

interface TaskKind {
	readonly kind: 'task';
}
type TaskEntry = Extract<ClaudeEntry, TaskKind>;

interface ProgressKind {
	readonly kind: 'progress';
}
type Progress = Extract<ClaudeEntry, ProgressKind>['progress'];

interface ResultKind {
	readonly kind: 'result';
}
type ResultEntry = Extract<ClaudeEntry, ResultKind>['result'];

interface ContextKind {
	readonly kind: 'context';
}
type ContextEntry = Extract<ClaudeEntry, ContextKind>;

interface AssistantType {
	readonly type: 'assistant';
}
type ReplyFact = Extract<Fact, AssistantType>;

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
			facts: factsOf.bind(null, histories),
		},
		sink,
	);
}

/** Reads the log twice. A message can precede the start of its thread. */
export async function claudeActivity(
	{ main, log, tools, transcripts = [], facts = () => [] }: ClaudeLog,
	sink: EvidenceSink,
) {
	const index = new ThreadIndex(main);
	for await (const row of log()) index.scan(row);

	for await (const fact of facts()) if (fact !== null) index.recordFact(fact);

	const names = new Map<string, ServerTool | null>();
	for (const tool of tools) {
		const key = `mcp__${tool.server}__${tool.tool}`;
		names.set(key, names.has(key) ? null : tool);
	}

	const session = { names, blobs: new Blobs(), reads: new Map<string, string>() };
	for await (const row of log()) {
		for (const placed of index.inPlace(row)) {
			for (const record of rowRecords(placed, index, session)) {
				index.recordRequest(record);
				sink.record(record);
			}
		}

		// oxlint-disable-next-line no-await-in-loop -- the files of one row at a time
		await settleAll(
			session.blobs.take().map(async ([path, bytes]) => await sink.blob(path, bytes)),
		);
	}
	return index.finish(transcripts);
}

function* rowRecords(row: ClaudeEntry, index: ThreadIndex, session: SessionState) {
	switch (row.kind) {
		case 'unknown':
		case 'denial':
			return;
		case 'hook':
		case 'hidden':
			yield row;
			return;
		case 'ended':
			index.recordEnd(row.taskId, row.at);
			return;
		case 'result':
			index.recordResult(row.result);
			return;
		case 'context': {
			const { label, text } = row.origin;
			yield {
				...index.recordMessage(row.origin, null),
				kind: 'system',
				label,
				text,
			} satisfies SessionRecord;
			return;
		}
		case 'compaction': {
			const { timestamp, compact_metadata: metadataOf } = row.origin;
			yield {
				...index.recordMessage(row.origin, null),
				kind: 'compaction',
				...metadata({ startedAt: earlier(timestamp, metadataOf?.duration_ms) }),
			} satisfies SessionRecord;
			return;
		}
		case 'progress':
			yield* index.recordProgress(row.progress);
			return;
		case 'task': {
			const task = index.recordTask(row.origin, row.taskId);
			if (typeof task !== 'undefined') yield task;
			return;
		}
		case 'assistant':
		case 'user':
			yield* messageRecords(row, index.recordMessage(row.origin, row.message.id), {
				...session,
				index,
			});
	}
}

function* messageRecords(
	{ kind: role, message: { id, content }, origin }: MessageEntry,
	source: MessageSource,
	{ names, blobs, reads, index }: IndexedSession,
) {
	const began = metadata({ writingStartedAt: index.startOf(origin.uuid) });
	const spoken =
		role === 'assistant'
			? { ...index.replyMarks(id, origin), ...began }
			: {
					...index.inputMarks(source, origin),
					...metadata({ queuedAt: origin.queuedAt }),
					...index.receiptOf(origin.uuid),
				};

	if (typeof content === 'string') {
		yield {
			...source,
			kind: 'content' as const,
			role,
			...spoken,
			content: { type: 'text' as const, text: content },
		};
		return;
	}

	for (const part of content) {
		switch (part.type) {
			case 'tool_use': {
				const request: Writable<ToolRequest> = {
					...source,
					kind: 'request',
					format: 'json',
					name: part.name,
					toolUseId: part.id,
					input: part.input,
					...began,
					...metadata({ startedAt: index.callOf(part.id) }),
				};
				const mcp = names.get(part.name);
				if (typeof mcp !== 'undefined' && mcp !== null) request.mcp = mcp;

				const path = readPathOf(part.name, part.input);
				if (typeof path === 'string') {
					request.reads = [readPath(path)];
					reads.set(part.id, path);
				}

				if (sendsMessage(part.name)) request.sends = true;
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

				const { tool_use_result: result } = origin;
				if (typeof result !== 'undefined' && result !== null) {
					if (result.interrupted === true) completion.interrupted = true;
					index.recordLaunched(result);

					const details = detailsOf(result);
					if (typeof details !== 'undefined') completion.details = details;
				}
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
					...spoken,
					content: opaquePart(part.value),
				};
				break;
			case 'image':
			case 'document':
				yield {
					...source,
					kind: 'content' as const,
					role,
					...spoken,
					content: blobOf(part, blobs),
				};
				break;
			case 'text':
				yield {
					...source,
					kind: 'content' as const,
					role,
					...spoken,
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
					...began,
					content: { type: 'thinking' as const, text: part.thinking },
				};
				break;
		}
	}
}

type ToolUseResult = NonNullable<MessageEntry['origin']['tool_use_result']>;

/** The output holds the content. The input holds the rest of a written file. No bytes stay inline. */
function detailsOf({
	interrupted: _,
	content: __,
	originalFile: ___,
	file,
	...details
}: ToolUseResult) {
	if (typeof file !== 'undefined') {
		const { content: ____, base64: _____, ...lines } = file;
		return { ...details, file: lines };
	}

	const { length } = Object.keys(details);
	if (length > 0) return details;
}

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

/** Only a read names the file that it returns. */
function blobOf(block: FileBlock, blobs: Blobs, file?: string) {
	const { title, source } = block;
	return source.type === 'unknown'
		? opaquePart({ ...block, title: title ?? null, source: source.value })
		: blobs.add({ data: source.data, mediaType: source.media_type, file: file ?? title });
}

async function* factsOf(histories: SessionLogs['histories']) {
	for (const { lines } of histories) yield* decodeLines(lines(), decodeFact);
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

type ContentBlock = Exclude<MessageEntry['message']['content'], string>[number];

interface ToolResultType {
	readonly type: 'tool_result';
}

type ToolResult = Extract<ContentBlock, ToolResultType>;

type ResultContent = Exclude<ToolResult['content'], undefined>;
interface FileType {
	readonly type: 'document' | 'image';
}

type FileBlock = Extract<ContentBlock, FileType>;

/** The fields that place a row in a thread. Only a message can name its agent. */
interface SpokenOrigin extends Partial<
	Pick<MessageEntry['origin'], 'agent_id' | 'subagent_type' | 'uuid'>
> {
	readonly type: string;
	readonly parent_tool_use_id?: string | null | undefined;
	readonly timestamp?: string | null | undefined;
}

type MessageSource = Pick<SessionRecord, 'threadId' | 'messageId' | 'timestamp' | 'withdrawn'>;

interface ClaudeLog {
	readonly main: string | undefined;
	readonly log: () => AsyncIterable<ClaudeEntry> | Iterable<ClaudeEntry>;
	readonly tools: readonly ServerTool[];
	readonly transcripts?: Iterable<string>;
	/** What only the histories of the threads tell. */
	readonly facts?: () => AsyncIterable<Fact | null> | Iterable<Fact | null>;
}

/** The tools that send a message to another agent. */
function sendsMessage(tool: string) {
	switch (tool) {
		case 'SendMessage':
		case 'SubagentHandback':
			return true;
		default:
			return false;
	}
}

const PROMPT = { prompt: true } as const;

interface Receipt {
	readonly queuedAt: string;
	readonly timestamp: string;
}

/** The call of a finished run and the task behind it. */
interface TaskRun {
	readonly sender: string;
	readonly ends?: string;
}

class ThreadIndex {
	readonly #main: ClaudeLog['main'];
	readonly #threads = new Map<string, ThreadDraft>();
	readonly #agents = new Map<string, string>();
	readonly #launches = new Map<string, TaskEntry['origin']>();
	/** The agent calls and the thread of each request by its tool use ID. */
	readonly #requests = new Map<string, Pick<Thread, 'parentId' | 'agent'>>();
	/** The final state of each reply by its message ID. */
	readonly #replies = new Map<string, ReplyFact>();
	/** When the model began each block by the ID of its message. */
	readonly #starts = new Map<string, string>();
	/** When Claude Code called the model by the ID of the request. */
	readonly #requested = new Map<string, string>();
	/** When Claude Code started each tool call by its tool use ID. */
	readonly #calls = new Map<string, string>();
	/** When each message that began a turn was sent and received. */
	readonly #receipts = new Map<string, Receipt>();
	/** When the last run of each task ended. */
	readonly #ends = new Map<string, string>();
	/** The thread of each message that this session wrote. A history can also hold older ones. */
	readonly #writers = new Map<string, ThreadDraft>();
	/** Why each denied call did not run by its tool use ID. */
	readonly #denied = new Map<string, Permission>();
	/** The messages that Claude Code took back. */
	readonly #withdrawn = new Set<string>();
	/** Each run of a background task by its run ID. */
	readonly #runs = new Map<string, TaskRun>();
	/** The messages that the stream left out by the ID of the one that follows them. */
	readonly #missed = new Map<string, (MessageEntry | ContextEntry)[]>();
	/** The subagents whose prompt came. */
	readonly #prompted = new Set<string>();
	readonly #gaps: EvidenceGap[] = [];

	constructor(main: ClaudeLog['main']) {
		this.#main = main;
		if (typeof main === 'string') this.#threads.set(main, { id: main });
		else this.#gaps.push({ kind: 'missing-main-agent' });
	}

	/** Every row must pass before the first record. */
	scan(row: ClaudeEntry) {
		switch (row.kind) {
			case 'hidden':
			case 'hook':
			case 'progress':
			case 'unknown':
				return;
			case 'context':
				this.#place(row);
				return;
			case 'ended':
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
				if (typeof row.origin.run_id === 'string') {
					this.#runs.set(row.origin.run_id, {
						sender: row.taskId,
						...metadata({ ends: row.origin.tool_use_id }),
					});
				}
				break;
			case 'assistant':
			case 'user': {
				const { supersedes } = row.origin;
				this.#place(row);
				if (typeof supersedes === 'undefined' || supersedes === null) break;
				for (const id of supersedes) this.#withdrawn.add(id);
				break;
			}
			case 'compaction':
				break;
		}
		recordAgent(this.#agents, row.origin);
	}

	#place(row: MessageEntry | ContextEntry) {
		const { before } = row.origin;
		if (typeof before !== 'string') return;
		this.#missed.getOrInsertComputed(before, () => []).push(row);
	}

	/** The log holds the messages that the stream left out at its end. */
	*inPlace(row: ClaudeEntry) {
		switch (row.kind) {
			case 'assistant':
			case 'user': {
				const { before, uuid } = row.origin;
				if (typeof before === 'string') return;

				const missed = this.#missed.get(uuid ?? '');
				if (typeof missed !== 'undefined') yield* missed;
				yield row;
				return;
			}
			case 'context':
				if (typeof row.origin.before !== 'string') yield row;
				return;
			case 'compaction':
			case 'denial':
			case 'ended':
			case 'hidden':
			case 'hook':
			case 'progress':
			case 'result':
			case 'task':
			case 'unknown':
				yield row;
		}
	}

	recordFact(fact: Fact) {
		switch (fact.type) {
			case 'assistant': {
				// Claude writes one line for each block of a reply. The last one is final.
				this.#replies.set(fact.message.id, fact);

				const { timestamp, thinkingDurationMs, toolInputStreamMs } = fact;
				const start = earlier(timestamp, thinkingDurationMs ?? toolInputStreamMs);
				if (start !== null) this.#starts.set(fact.uuid, start);
				break;
			}
			case 'api-request':
				this.#requested.set(fact.id, fact.timestamp);
				break;
			case 'call-started':
				this.#calls.set(fact.toolUseId, fact.timestamp);
				break;
			case 'user':
				this.#receipts.set(fact.uuid, {
					queuedAt: new Date(fact.sentAtMs).toISOString(),
					timestamp: fact.timestamp,
				});
				break;
		}
	}

	startOf(messageId: string | null | undefined) {
		return this.#starts.get(messageId ?? '');
	}

	callOf(toolUseId: string) {
		return this.#calls.get(toolUseId);
	}

	/** The log holds the prompt as the Harness sent it. Only the history tells when Claude Code took it. */
	receiptOf(messageId: string | null | undefined) {
		return this.#receipts.get(messageId ?? '');
	}

	/** The main thread works once for each result. The result gives how long that took. */
	recordResult(result: ResultEntry) {
		if (typeof this.#main !== 'string') return;

		const {
			written_at: endedAt,
			duration_ms: duration,
			terminal_reason: reason,
			subtype,
		} = result;
		const completed = subtype === 'success' && result.is_error !== true;
		const thread = this.#threads.getOrInsert(this.#main, { id: this.#main });
		startPeriod(thread, earlier(endedAt, duration));
		endPeriod(thread, { endedAt, status: completed ? 'completed' : 'failed', reason });
	}

	/** The end itself comes shortly before the report of the end. */
	recordEnd(taskId: string, at: number | null | undefined) {
		const end = isoTime(at);
		if (end !== null) this.#ends.set(taskId, end);
	}

	/** The result of a call that started a subagent names its model. */
	recordLaunched({ agentId: id, resolvedModel: model }: ToolUseResult) {
		if (typeof id !== 'string' || typeof model !== 'string') return;

		const thread = this.#threads.getOrInsert(id, { id });
		thread.model = model;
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

	/**
	 * The origin names the subagent or the background task that sent a message. The SDK gives only a typed
	 * message a human origin. The first message of a subagent is its prompt. A thread that the log does not
	 * name has none.
	 */
	inputMarks({ threadId }: MessageSource, { origin }: MessageEntry['origin']) {
		if (typeof origin?.from === 'string') return { sender: origin.from };
		if (typeof origin?.runId === 'string') {
			return this.#runs.get(origin.runId) ?? { sender: origin.runId };
		}
		if (typeof threadId === 'undefined') return {};
		if (threadId === this.#main) return origin?.kind === 'human' ? PROMPT : {};
		if (this.#prompted.has(threadId)) return {};

		this.#prompted.add(threadId);
		return PROMPT;
	}

	replyMarks(id: MessageEntry['message']['id'], { aborted, error }: MessageEntry['origin']) {
		return { ...this.#phaseOf(id, aborted === true), ...metadata({ error }) };
	}

	#phaseOf(messageId: string | null | undefined, aborted: boolean) {
		if (aborted) return { phase: 'partial_answer' as const };

		if (typeof messageId !== 'string') return {};

		const reply = this.#replies.get(messageId);
		if (typeof reply === 'undefined') return {};

		const { stop_reason: reason } = reply.message;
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

	/** Only a request that a thread names tells more about that thread. */
	recordRequest(record: SessionRecord) {
		if (record.kind !== 'request') return;

		const { toolUseId, threadId, name, input } = record;
		const call = nameCallByTool(name, input);
		this.#requests.getOrInsert(
			toolUseId,
			metadata({ parentId: threadId, agent: call?.kind === 'agent' ? call.name : null }),
		);
	}

	recordMessage(value: SpokenOrigin, messageId: MessageEntry['message']['id']) {
		const parent = value.parent_tool_use_id;
		const threadId = threadOf(value, this.#agents, this.#main);
		const source: Writable<MessageSource> = metadata({
			threadId,
			messageId,
			timestamp: value.timestamp,
		});
		if (typeof value.uuid === 'string' && this.#withdrawn.has(value.uuid)) {
			source.withdrawn = true;
		}

		if (typeof threadId === 'string') {
			const thread: ThreadDraft = this.#threads.getOrInsert(threadId, { id: threadId });
			if (typeof parent === 'string') thread.parentToolUseId ??= parent;
			if (typeof value.subagent_type === 'string') thread.agent ??= value.subagent_type;
			if (typeof messageId === 'string') this.#writers.set(messageId, thread);
		} else if (typeof parent === 'string') {
			this.#gaps.push({ kind: 'unknown-agent', toolUseId: parent });
		}

		return source;
	}

	recordTask(value: TaskEntry['origin'], id: TaskEntry['taskId']) {
		if (
			!this.#threads.has(id) &&
			value.task_type !== 'local_agent' &&
			typeof value.subagent_type !== 'string' &&
			typeof value.spawn_depth !== 'number'
		) {
			return;
		}

		const launch = this.#launches.get(id);
		const phase = taskPhase(value);
		if (typeof phase === 'undefined') return;

		const thread: ThreadDraft = this.#threads.getOrInsert(id, { id });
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

		if (phase === 'started') startPeriod(thread, value.written_at);
		else endPeriod(thread, { endedAt: this.#ends.get(id) ?? value.written_at, status: phase });

		return {
			kind: 'thread',
			threadId: id,
			childId: id,
			phase,
			...metadata({ timestamp: value.written_at, toolUseId: value.tool_use_id }),
		} satisfies ThreadRecord;
	}

	/** A `Workflow` reports its agents only here. They have no task of their own. */
	*recordProgress({
		tool_use_id: call,
		written_at: written,
		workflow_progress: agents,
	}: Progress) {
		if (typeof agents === 'undefined' || agents === null) return;
		for (const { agentId: id, agentType: agent, label: task, state, model, ...run } of agents) {
			if (typeof id !== 'string') continue;

			const thread: ThreadDraft = this.#threads.getOrInsert(id, { id });
			Object.assign(thread, metadata({ parentToolUseId: call, agent, task, model }));
			// Each report repeats every attempt so far.
			thread.periods ??= [];
			const index = typeof run.attempt === 'number' ? run.attempt - 1 : 0;
			thread.periods[index] = periodOf(run, state === 'done');
			if (state !== 'done') continue;
			yield {
				kind: 'thread',
				threadId: id,
				childId: id,
				phase: 'completed',
				...metadata({ timestamp: written }),
			} satisfies ThreadRecord;
		}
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

			const { effort, requestRef, message } = reply;
			const { model, usage } = message;
			countReply(thread, {
				id,
				model,
				usage: {
					inputTokens: usage.input_tokens,
					outputTokens: usage.output_tokens,
					cacheReadInputTokens: usage.cache_read_input_tokens,
					cacheCreationInputTokens: usage.cache_creation_input_tokens,
				},
				...metadata({
					reasoningTokens: usage.output_tokens_details?.thinking_tokens,
					effort,
					stopReason: message.stop_reason,
					calledAt: this.#requested.get(requestRef ?? ''),
					skill: reply.attributionSkill,
					plugin: reply.attributionPlugin,
					agent: reply.attributionAgent,
				}),
			});
		}

		for (const id of transcripts) {
			if (!this.#threads.has(id)) {
				this.#gaps.push({ kind: 'unlinked-transcript', agentId: id });
			}
		}

		return {
			threads: this.#threads.values().toArray(),
			gaps: this.#gaps,
		} satisfies SessionIndex;
	}
}

type WorkflowAgent = NonNullable<Progress['workflow_progress']>[number];

function periodOf(
	{
		queuedAt,
		startedAt,
		durationMs,
	}: Pick<WorkflowAgent, 'queuedAt' | 'startedAt' | 'durationMs'>,
	done: boolean,
) {
	const period: Writable<Period> = metadata({
		queuedAt: isoTime(queuedAt),
		startedAt: isoTime(startedAt),
	});

	if (!done) return period;

	period.status = 'completed';
	if (typeof startedAt === 'number' && typeof durationMs === 'number') {
		period.endedAt = new Date(startedAt + durationMs).toISOString();
	}
	return period;
}

function isoTime(milliseconds: number | null | undefined) {
	return typeof milliseconds === 'number' ? new Date(milliseconds).toISOString() : null;
}

/** The start of something that ended at the time and took this long. Null when either is unknown. */
function earlier(end: string | null | undefined, milliseconds: number | null | undefined) {
	return typeof end === 'string' && typeof milliseconds === 'number'
		? new Date(Date.parse(end) - milliseconds).toISOString()
		: null;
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

function taskPhase({ subtype, status }: TaskEntry['origin']) {
	if (subtype === 'task_started') return 'started';
	if (typeof status !== 'string') return;
	switch (status) {
		case 'completed':
		case 'stopped':
		case 'failed':
			return status;
		default:
	}
}
