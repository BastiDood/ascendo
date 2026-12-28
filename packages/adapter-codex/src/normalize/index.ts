import {
	Blobs,
	countReply,
	decodeLines,
	endPeriod,
	isoTime,
	metadata,
	opaquePart,
	readPath,
	startPeriod,
	type ThreadDraft,
} from '@ascendo/adapter/evidence';
import { settleAll } from '@ascendo/adapter/settle';
import type { EvidenceGap, OutputPart, ServerTool } from '@ascendo/core';
import type {
	Content,
	ContentRecord,
	EvidenceSink,
	SessionIndex,
	SessionLogs,
	SessionRecord,
	ThreadRecord,
	ToolCompletion,
	ToolInput,
	ToolRequest,
} from '@ascendo/core/harness';
import type { Except, Writable } from 'type-fest';
import { z } from 'zod';

import { decode, hasKind, type Operation, type Response, type CodexEntry } from '#entries.ts';
import { tokensOf } from '#tokens.ts';

import { isRecorded } from './script.ts';

interface RolloutEntries {
	readonly id: string;
	readonly inherited: number | undefined;
	/** Each call reads the rollout from its start. */
	readonly entries: () => AsyncGenerator<CodexEntry, void>;
}

/** SDK item IDs are local display IDs. Only native histories retain model call IDs across threads. */
export async function normalize(
	{ main, histories }: Pick<SessionLogs, 'main' | 'histories'>,
	_: readonly ServerTool[],
	sink: EvidenceSink,
) {
	const rollouts = histories.map(({ id, inherited, lines }) => ({
		id,
		inherited,
		entries: () => decodeLines(lines(), decode),
	}));
	return await codexActivity(main, sink, rollouts);
}

export async function codexActivity(
	main: string | undefined,
	sink: EvidenceSink,
	rollouts: readonly RolloutEntries[],
) {
	// Only the first line of a rollout describes its thread.
	const headers = await settleAll(
		rollouts.map(async ({ id, inherited, entries }) => {
			await using rows = entries();
			const first = await rows.next();
			return { id, inherited, header: first.done === true ? null : first.value };
		}),
	);
	const index = new ThreadIndex(headers, main);
	const blobs = new Blobs();
	for (const { id, inherited, entries } of rollouts) {
		if (typeof inherited === 'undefined') continue;

		// Only a request names the file whose image its output returns.
		const context = {
			blobs,
			viewed: new Map<string, string>(),
			written: new Map<string, string>(),
			senders: index.paths,
			isMain: id === main,
		};
		const reply = new OpenReply(sink);
		const thread = index.threads.getOrInsert(id, { id });
		let ordinal = 0;
		// oxlint-disable-next-line no-await-in-loop -- one line of one thread at a time
		for await (const row of entries()) {
			const at = ordinal++;
			if (at < inherited) continue;
			recordRow(thread, row);
			for (const record of rolloutRecords(id, row, context)) {
				if (record.kind === 'thread' && record.phase === 'started') {
					index.recordSpawn(id, record);
				}
				reply.add(record);
			}

			if (row.kind === 'token_usage_record') reply.close(row.payload.response_id);

			// oxlint-disable-next-line no-await-in-loop -- the files of one row at a time
			await settleAll(
				blobs.take().map(async ([path, bytes]) => await sink.blob(path, bytes)),
			);
		}
		reply.close();
	}
	return {
		threads: index.threads.values().toArray(),
		gaps: index.gaps,
	} satisfies SessionIndex;
}

type WrittenRecord = Writable<ToolRequest> | Writable<ContentRecord>;

/**
 * Codex names a reply only after its last block. Until then, this holds back its blocks and whatever the
 * thread recorded between them.
 */
class OpenReply {
	readonly #sink: Pick<EvidenceSink, 'record'>;
	readonly #records: SessionRecord[] = [];
	readonly #written: WrittenRecord[] = [];

	constructor(sink: Pick<EvidenceSink, 'record'>) {
		this.#sink = sink;
	}

	add(record: SessionRecord) {
		switch (record.kind) {
			case 'request':
				this.#written.push(record);
				break;
			case 'content':
				if (record.role === 'assistant') this.#written.push(record);
				break;
			case 'completion':
			case 'hidden':
			case 'hook':
			case 'compaction':
			case 'system':
			case 'thread':
				break;
		}
		if (this.#written.length > 0) this.#records.push(record);
		else this.#sink.record(record);
	}

	/** An interrupted reply has no ID. */
	close(id?: string) {
		if (typeof id === 'string') for (const record of this.#written) record.messageId = id;
		for (const record of this.#records) this.#sink.record(record);
		this.#written.length = 0;
		this.#records.length = 0;
	}
}

interface RolloutHeader extends Pick<RolloutEntries, 'id' | 'inherited'> {
	/** Null for an empty rollout. */
	readonly header: CodexEntry | null;
}

/** Index every captured thread before linking spawns across independent rollouts. */
class ThreadIndex {
	readonly threads = new Map<string, ThreadDraft>();
	readonly gaps: EvidenceGap[] = [];
	readonly #main: string | undefined;

	constructor(rollouts: Iterable<RolloutHeader>, main?: string) {
		this.#main = main;
		for (const { id, inherited, header } of rollouts) {
			const thread: ThreadDraft = { id };

			if (header?.kind === 'session_meta') {
				const { payload } = header;
				Object.assign(
					thread,
					metadata({
						parentId: payload.parent_thread_id,
						agent: payload.agent_role,
						path: payload.agent_path,
						forkedFrom: payload.forked_from_id,
						task: payload.agent_path?.split('/').at(-1),
					}),
				);
			}
			this.threads.set(id, thread);

			if (typeof inherited === 'undefined') {
				this.gaps.push({ kind: 'unknown-history-boundary', agentId: id });
			}
		}

		if (typeof main === 'undefined') {
			this.gaps.push({ kind: 'missing-main-agent' });
		} else if (!this.threads.has(main)) {
			this.gaps.push({ kind: 'missing-transcript', agentId: main });
		}
	}

	/** The main thread has no path of its own in its header. */
	get paths() {
		const paths = new Map<string, string>();
		if (typeof this.#main === 'string') paths.set('/root', this.#main);
		for (const { id, path } of this.threads.values()) {
			if (typeof path === 'string') paths.set(path, id);
		}
		return paths;
	}

	recordSpawn(
		parentId: string,
		{ childId: id, toolUseId, model }: Pick<ThreadRecord, 'childId' | 'toolUseId' | 'model'>,
	) {
		if (!this.threads.has(id)) this.gaps.push({ kind: 'missing-transcript', agentId: id });

		const child: ThreadDraft = this.threads.getOrInsert(id, { id });
		child.parentId ??= parentId;
		if (typeof model === 'string') child.model = model;
		if (child.parentId === parentId && typeof toolUseId === 'string') {
			child.parentToolUseId = toolUseId;
		}
	}
}

/** Some rows tell about the whole thread and not about one event. */
function recordRow(thread: ThreadDraft, row: CodexEntry) {
	switch (row.kind) {
		case 'token_usage_record': {
			const { response_id: replyId, model, usage } = row.payload;
			countReply(thread, {
				id: replyId,
				model,
				usage: tokensOf(usage),
				...metadata({
					reasoningTokens: usage.reasoning_output_tokens,
					effort: thread.effort,
				}),
			});
			break;
		}
		case 'turn_context':
			if (typeof row.payload.effort === 'string') thread.effort = row.payload.effort;
			break;
		case 'turn':
			recordTurn(thread, row);
			break;
		case 'event_msg':
		case 'response_item':
		case 'session_meta':
		case 'unknown':
			break;
	}
}

interface TurnKind {
	readonly kind: 'turn';
}

function recordTurn(
	thread: ThreadDraft,
	{ turn, timestamp }: Pick<Extract<CodexEntry, TurnKind>, 'turn' | 'timestamp'>,
) {
	switch (turn.type) {
		case 'task_started':
			startPeriod(thread, timestamp);
			break;
		case 'task_complete':
			endPeriod(thread, { endedAt: timestamp, status: 'completed' });
			break;
		case 'turn_aborted':
			endPeriod(thread, {
				endedAt: timestamp,
				status: 'interrupted',
				reason: turn.reason,
			});
			break;
	}
}

function* rolloutRecords(id: string, row: CodexEntry, context: ThreadContext) {
	switch (row.kind) {
		case 'unknown':
		case 'session_meta':
		case 'token_usage_record':
		case 'turn_context':
		case 'turn':
			return;
		case 'response_item':
		case 'event_msg':
			break;
	}

	const source: RecordSource = {
		threadId: id,
		...metadata({ timestamp: row.timestamp }),
	};

	yield* row.kind === 'response_item'
		? responseRecords(source, row.item, context)
		: operationRecords(source, row, context);
}

interface RecordSource extends Pick<SessionRecord, 'timestamp'> {
	readonly threadId: string;
}

interface CompletedKind {
	readonly kind: 'event_msg';
}
type CompletedEntry = Extract<CodexEntry, CompletedKind>;

function* operationRecords(
	source: RecordSource,
	{
		event: { started_at_ms: startedAt, completed_at_ms: endedAt },
		item,
	}: Pick<CompletedEntry, 'event' | 'item'>,
	{ blobs, written }: Pick<ThreadContext, 'blobs' | 'written'>,
) {
	const timed = {
		...source,
		...metadata({ startedAt: isoTime(startedAt), endedAt: isoTime(endedAt) }),
	};

	if (typeof item.id !== 'string') return;
	switch (item.type) {
		case 'WebSearch': {
			const search: Writable<ToolCompletion> = {
				...timed,
				kind: 'completion',
				toolUseId: item.id,
				name: item.type,
				input: { query: item.query, action: item.action },
			};
			if (typeof item.results !== 'undefined') {
				search.output = [{ type: 'structured', value: item.results }];
			}
			yield search;
			return;
		}
		case 'ContextCompaction':
			yield {
				...source,
				kind: 'compaction',
				...metadata({ startedAt: isoTime(startedAt) }),
			} satisfies SessionRecord;
			return;
		case 'Reasoning':
		case 'AgentMessage': {
			const began = isoTime(startedAt);
			if (began !== null) written.set(item.id, began);
			return;
		}
		case 'ImageView': {
			const path = filePathOf(item.path);
			yield {
				...timed,
				kind: 'completion',
				toolUseId: item.id,
				name: item.type,
				input: { path },
				reads: [readPath(path)],
				success: true,
			} satisfies SessionRecord;
			return;
		}
		case 'SubAgentActivity':
			yield* threadRecords(source, item, item.id);
			return;
		case 'McpToolCall':
		case 'CommandExecution':
		case 'FileChange': {
			const completion: Writable<ToolCompletion> = {
				...timed,
				kind: 'completion',
				toolUseId: item.id,
				name: item.type,
			};
			const output = operationOutput(item, blobs);
			if (output.length > 0) completion.output = output;
			if (
				item.type === 'CommandExecution' &&
				(isCut(item.aggregated_output ?? '') || isRedacted(item))
			) {
				completion.truncated = true;
			}
			if (typeof item.status === 'string') {
				completion.status = item.status;
				completion.success =
					item.status === 'completed' &&
					(item.type !== 'CommandExecution' ||
						typeof item.exit_code !== 'number' ||
						item.exit_code === 0);
			}

			switch (item.type) {
				case 'McpToolCall':
					if (typeof item.server === 'string' && typeof item.tool === 'string') {
						completion.mcp = { server: item.server, tool: item.tool };
						if (typeof item.arguments !== 'undefined') {
							completion.input = item.arguments;
						}
					}
					break;
				case 'CommandExecution':
					if (typeof item.exit_code === 'number') completion.exitCode = item.exit_code;
					completion.input = { command: item.command, cwd: item.cwd };

					if (typeof item.parsed_cmd !== 'undefined' && item.parsed_cmd !== null) {
						const reads = item.parsed_cmd
							.values()
							.filter(command => command.type === 'read')
							.map(({ path }) => readPath(path, item.cwd))
							.toArray();
						if (reads.length > 0) completion.reads = reads;
					}
					break;
				case 'FileChange':
					if (typeof item.stderr === 'string' && item.stderr !== '') {
						completion.details = { stdout: item.stdout, stderr: item.stderr };
					}
					if (typeof item.changes !== 'undefined') completion.input = item.changes;
					break;
			}

			yield completion;
		}
	}
}

const FILE_URL = 'file://';

/** Codex names a viewed image by a URL. Its path can start with a drive or a placeholder. */
function filePathOf(url: string) {
	if (!url.startsWith(FILE_URL)) return url;

	const path = decodeURI(url.slice(FILE_URL.length));
	return path.charAt(2) === ':' || path.charAt(1) === '{' ? path.slice(1) : path;
}

interface ShellType {
	readonly type: 'CommandExecution';
}
type ShellOperation = Extract<Operation, ShellType>;

interface ToolOperation {
	readonly type: 'McpToolCall' | 'CommandExecution' | 'FileChange';
}

/** An operation without a reported output gives no part. */
function operationOutput(
	item: Extract<Operation, ToolOperation>,
	blobs: Pick<Blobs, 'add'>,
): OutputPart[] {
	switch (item.type) {
		case 'CommandExecution':
			return texts(item.aggregated_output);
		case 'FileChange':
			return texts(item.stdout, item.stderr);
		case 'McpToolCall': {
			const { result, error } = item;
			const parts = texts(error?.message);
			if (typeof result === 'undefined' || result === null) return parts;
			for (const part of result.content) {
				switch (part.type) {
					case 'text':
						parts.push({ type: 'text', text: part.text });
						break;
					case 'image':
					case 'audio':
						parts.push(blobs.add({ data: part.data, mediaType: part.mimeType }));
						break;
					case 'resource_link':
						parts.push({ type: 'structured', value: part });
						break;
					case 'unknown':
						parts.push(opaquePart(part.value));
						break;
				}
			}

			const { structuredContent: value } = result;
			if (typeof value !== 'undefined' && value !== null) {
				parts.push({ type: 'structured', value });
			}
			return parts;
		}
	}
}

/** A rollout keeps at most this much of the output of a command. It drops the rest from the middle. */
const KEPT_BYTES = 64 * 1024;
/** Both parts end at a whole character of up to four bytes. */
const LOST_BYTES = 6;

/** An output that fills the limit counts as cut. Codex names no cut in its data. */
function isCut(output: string) {
	return Buffer.byteLength(output) >= KEPT_BYTES - LOST_BYTES;
}

/** Codex hides what looks like a secret in the record of a command that the sandbox seems to have denied. */
function isRedacted({ command, cwd }: Pick<ShellOperation, 'command' | 'cwd'>) {
	return [...command, cwd].some(text => text.includes('[REDACTED_SECRET]'));
}

function texts(...outputs: readonly (string | null | undefined)[]) {
	const parts: OutputPart[] = [];
	for (const text of outputs) {
		if (typeof text === 'string') parts.push({ type: 'text', text });
	}
	return parts;
}

interface AgentOperation {
	readonly type: 'SubAgentActivity';
}

/** Codex reports each start, each message, and each end of a subagent in the thread that caused it. */
function* threadRecords(
	source: RecordSource,
	{ agent_thread_id: childId, kind: phase, model }: Extract<Operation, AgentOperation>,
	toolUseId: string,
) {
	if (typeof childId !== 'string' || typeof phase !== 'string') return;

	const record = { ...source, kind: 'thread' as const, childId };

	switch (phase) {
		case 'started':
			yield { ...record, phase, toolUseId, ...metadata({ model }) } satisfies SessionRecord;
			break;
		case 'interacted':
			yield { ...record, phase: 'messaged', toolUseId } satisfies SessionRecord;
			break;
		case 'completed':
		case 'interrupted':
			yield { ...record, phase } satisfies SessionRecord;
			break;
		default:
	}
}

type FilePaths = Map<string, string>;
interface ThreadContext {
	readonly blobs: Blobs;
	/** When the model began each block by its ID. Codex reports it before the block. */
	readonly written: FilePaths;
	/** The path of each viewed image by its call ID. */
	readonly viewed: FilePaths;
	/** The ID of each thread by the path that Codex gives it. */
	readonly senders: ReadonlyMap<string, string>;
	/** This is the main thread. The stream of the SDK tells which of its commands never ended. */
	readonly isMain: boolean;
}

function* responseRecords(
	source: RecordSource,
	item: Response,
	{ blobs, viewed, written, senders, isMain }: ThreadContext,
) {
	switch (item.type) {
		case 'reasoning':
		case 'agent_message':
		case 'message': {
			if (item.type === 'message' && item.role === 'developer') {
				yield* systemRecords(source, item);
				return;
			}

			const role = roleOf(item);
			if (role === null) return;

			const spoken: Writable<Except<ContentRecord, 'content'>> = {
				...source,
				kind: 'content',
				role,
				...metadata({ writingStartedAt: written.get(item.id ?? '') }),
				...originOf(item, senders),
			};
			if (item.type === 'message' && hasKind(item, 'user.text')) spoken.prompt = true;

			const groups =
				item.type === 'reasoning'
					? ([
							{ type: 'reasoning_summary', parts: item.summary },
							{ type: 'thinking', parts: item.content },
						] as const)
					: ([{ type: 'text', parts: item.content }] as const);
			for (const { type, parts } of groups) {
				if (typeof parts === 'undefined' || parts === null) continue;

				for (const part of parts) {
					yield {
						...spoken,
						content: contentOf(part, type, blobs),
					} satisfies SessionRecord;
				}
			}
			return;
		}
		case 'web_search_call':
			return;
		case 'function_call':
		case 'custom_tool_call':
		case 'local_shell_call':
		case 'function_call_output':
		case 'custom_tool_call_output':
			break;
	}

	const id = item.type === 'local_shell_call' ? (item.call_id ?? item.id) : item.call_id;
	if (typeof id !== 'string') return;

	switch (item.type) {
		case 'function_call': {
			const request: Writable<ToolRequest> = {
				...source,
				kind: 'request',
				toolUseId: id,
				name: item.name,
				...parseArguments(item.arguments),
			};
			if (typeof item.namespace === 'string') request.namespace = item.namespace;

			const image = viewedPathOf(request);
			if (typeof image === 'string') viewed.set(id, image);
			yield request;
			break;
		}
		case 'custom_tool_call': {
			const request: Writable<ToolRequest> = {
				...source,
				kind: 'request',
				toolUseId: id,
				name: item.name,
				...metadata({ namespace: item.namespace }),
				format: 'text',
				input: item.input,
			};
			// Code mode runs a script as `exec`.
			if (isMain && item.name === 'exec' && isRecorded(item.input)) request.relays = true;
			yield request;
			break;
		}
		case 'local_shell_call':
			yield {
				...source,
				kind: 'request' as const,
				toolUseId: id,
				name: item.type,
				format: 'json' as const,
				input: item.action,
			};
			break;

		case 'function_call_output':
		case 'custom_tool_call_output':
			yield {
				...source,
				kind: 'completion' as const,
				toolUseId: id,
				output:
					typeof item.output === 'string'
						? [{ type: 'text' as const, text: item.output }]
						: item.output.map(part => outputOf(part, blobs, viewed.get(id))),
			};
			break;
	}
}

interface MessageType {
	readonly type: 'message';
}
type MessageItem = Extract<Response, MessageType>;

/** The instructions that Codex adds for the model. Each part has a label of its own. */
function* systemRecords(
	source: RecordSource,
	{ content, internal_chat_message_metadata_passthrough: metadata }: MessageItem,
) {
	if (typeof content === 'undefined' || content === null) return;
	for (const [index, part] of content.entries()) {
		if (part.type !== 'input_text') continue;
		yield {
			...source,
			kind: 'system',
			label: metadata?.content_item_kinds?.[index] ?? 'developer',
			text: part.text,
		} satisfies SessionRecord;
	}
}

interface ReasoningType {
	readonly type: 'reasoning';
}
type ReasoningItem = Extract<Response, ReasoningType>;
type MessagePart = NonNullable<
	MessageItem['content'] | ReasoningItem['content'] | ReasoningItem['summary']
>[number];

function contentOf(
	part: MessagePart,
	type: 'reasoning_summary' | 'text' | 'thinking',
	blobs: Pick<Blobs, 'add'>,
): Content {
	switch (part.type) {
		case 'input_image':
			return blobs.add(part.image_url);
		case 'remote':
		case 'unknown':
			return opaquePart(part.value);
		case 'input_text':
		case 'output_text':
		case 'reasoning_text':
		case 'summary_text':
		case 'text':
			return { type, text: part.text };
	}
}

interface CallOutputType {
	readonly type: 'function_call_output';
}
type CallOutput = Extract<Response, CallOutputType>['output'];

function outputOf(
	part: Exclude<CallOutput, string>[number],
	blobs: Pick<Blobs, 'add'>,
	file: string | undefined,
): OutputPart {
	switch (part.type) {
		case 'input_image':
			return blobs.add({ ...part.image_url, file });
		case 'input_audio':
			return blobs.add({ ...part.audio_url, file });
		case 'remote':
		case 'unknown':
			return opaquePart(part.value);
		case 'input_text':
			return { type: 'text', text: part.text };
	}
}

interface SpokenType {
	readonly type: 'agent_message' | 'message' | 'reasoning';
}

/** Who wrote the message and whether it is the answer. */
function originOf(item: Extract<Response, SpokenType>, senders: ReadonlyMap<string, string>) {
	switch (item.type) {
		case 'reasoning':
			return {};
		case 'agent_message':
			return metadata({ sender: senders.get(item.author ?? '') });
		case 'message':
			return typeof item.phase === 'string' ? phaseOf(item.phase) : {};
	}
}

function phaseOf(phase: string) {
	switch (phase) {
		case 'commentary':
		case 'final_answer':
			return { phase } as const;
		default:
			return {};
	}
}

/** The model reads the message of another thread as input. No event holds a system message. */
function roleOf(item: Extract<Response, SpokenType>) {
	switch (item.type) {
		case 'reasoning':
			return 'assistant';
		case 'agent_message':
			return 'user';
		case 'message':
			switch (item.role) {
				case 'assistant':
				case 'user':
					return item.role;
				default:
					return null;
			}
	}
}

/** Only the call of the image viewer names the file that its output holds. */
function viewedPathOf(request: ToolRequest) {
	if (request.name !== 'view_image' || request.format !== 'json') return;

	const image = ViewImage.parse(request.input);
	return image?.path;
}

/** The model can send other arguments. Codex then rejects the call. */
const ViewImage = z.union([z.looseObject({ path: z.string() }), z.unknown().transform(() => null)]);

function parseArguments(text: string): ToolInput {
	let input: unknown;
	try {
		input = JSON.parse(text);
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		// The model can issue a malformed request before the Harness reports a Tool error.
		return { format: 'invalid-json', input: text, inputText: text };
	}

	return { format: 'json', inputText: text, input };
}
