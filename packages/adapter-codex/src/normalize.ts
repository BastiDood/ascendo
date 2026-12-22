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
	Content,
	Observation,
	EvidenceGap,
	OutputPart,
	ServerTool,
	ToolInput,
	Thread,
	ToolRequest,
	ToolCompletion,
	TraceEvent,
} from '@ascendo/core';
import type { EvidenceSink, SessionIndex, SessionLogs } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';
import { z } from 'zod';

import { decode, entryOrigin, type Operation, type Response, type CodexEntry } from './entries.ts';
import { tokensOf } from './tokens.ts';

interface RolloutEntries {
	readonly id: string;
	readonly inherited: number | undefined;
	/** Each call reads the rollout from its start. */
	readonly entries: () => AsyncGenerator<CodexEntry, void>;
}

/** SDK item IDs are local display IDs. Only native histories retain model call IDs across threads. */
export async function normalize(
	{ main, histories }: SessionLogs,
	_: readonly ServerTool[],
	sink: EvidenceSink,
) {
	const rollouts = histories.map(({ id, inherited, lines }) => ({
		id,
		inherited,
		entries: () => decodeLines(lines(), decode),
	}));
	return await codexActivity(rollouts, main, sink);
}

export async function codexActivity(
	rollouts: readonly RolloutEntries[],
	main: string | undefined,
	sink: EvidenceSink,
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
		const files = { blobs, viewed: new Map<string, string>(), senders: index.paths };
		let ordinal = 0;
		// oxlint-disable-next-line no-await-in-loop -- one line of one thread at a time
		for await (const row of entries()) {
			const at = ordinal++;
			if (entryOrigin(at, inherited) !== 'owned') continue;
			index.recordRow(id, row);
			for (const event of rolloutEvents(id, row, at, files)) {
				if (event.kind === 'agent' && event.phase === 'started') {
					index.recordSpawn(id, event);
				}
				// oxlint-disable-next-line no-await-in-loop -- the events keep their order
				await sink.event(event);
			}

			await settleAll(
				blobs.take().map(async ([path, bytes]) => await sink.blob(path, bytes)),
			);
		}
	}
	return {
		threads: index.threads.values().toArray(),
		gaps: index.gaps,
	} satisfies SessionIndex;
}

interface RolloutHeader extends Pick<RolloutEntries, 'id' | 'inherited'> {
	/** Null for an empty rollout. */
	readonly header: CodexEntry | null;
}

/** Index every captured thread before linking spawns across independent rollouts. */
class ThreadIndex {
	readonly threads = new Map<string, Writable<Thread>>();
	readonly gaps: EvidenceGap[] = [];
	readonly #main: string | undefined;

	constructor(rollouts: readonly RolloutHeader[], main?: string) {
		this.#main = main;
		for (const { id, inherited, header } of rollouts) {
			const thread: Writable<Thread> = { id };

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
				this.gaps.push({ kind: 'unknown-history-boundary', threadId: id });
			}
		}

		if (typeof main === 'undefined') {
			this.gaps.push({ kind: 'missing-main-thread' });
		} else if (!this.threads.has(main)) {
			this.gaps.push({ kind: 'missing-transcript', threadId: main });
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

	/** Some rows tell about the whole thread and not about one event. */
	recordRow(id: string, row: CodexEntry) {
		const thread = this.threads.get(id);
		if (typeof thread === 'undefined') return;
		switch (row.kind) {
			case 'token_usage_record': {
				const { model, usage } = row.payload;
				countReply(thread, {
					model,
					tokens: tokensOf(usage),
					reasoningTokens: usage.reasoning_output_tokens,
				});
				break;
			}
			case 'turn_context':
				if (typeof row.payload.effort === 'string') thread.effort = row.payload.effort;
				break;
			case 'event_msg':
			case 'response_item':
			case 'session_meta':
			case 'unknown':
				break;
		}
	}

	recordSpawn(parentId: string, { agentId: id, toolUseId }: AgentEvent) {
		if (!this.threads.has(id)) this.gaps.push({ kind: 'missing-transcript', threadId: id });

		const child: Writable<Thread> = this.threads.getOrInsert(id, { id });
		child.parentId ??= parentId;
		if (child.parentId === parentId && typeof toolUseId === 'string') {
			child.parentToolUseId = toolUseId;
		}
	}
}

function* rolloutEvents(id: string, row: CodexEntry, ordinal: number, files: ViewedFiles) {
	switch (row.kind) {
		case 'unknown':
		case 'session_meta':
		case 'token_usage_record':
		case 'turn_context':
			return;
		case 'response_item':
		case 'event_msg':
			break;
	}

	const source: Observation = {
		threadId: id,
		position: { source: { kind: 'transcript', id }, line: ordinal + 1, block: 0 },
		...metadata({ timestamp: row.timestamp }),
	};

	yield* row.kind === 'response_item'
		? responseEvents(source, row.item, files)
		: operationEvents(source, row, files.blobs);
}

interface CompletedKind {
	readonly kind: 'event_msg';
}
type CompletedEntry = Extract<CodexEntry, CompletedKind>;

function* operationEvents(
	position: Observation,
	{
		event: { turn_id: turnId, started_at_ms: startedAtMs, completed_at_ms: completedAtMs },
		item,
	}: CompletedEntry,
	blobs: Blobs,
) {
	const source = {
		...position,
		...metadata({
			turnId,
			startedAtMs,
			completedAtMs,
		}),
	};

	if (typeof item.id !== 'string') return;
	switch (item.type) {
		case 'WebSearch': {
			const search: Writable<ToolCompletion> = {
				...source,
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
			yield { ...source, kind: 'compaction' } satisfies TraceEvent;
			return;
		case 'SubAgentActivity':
		case 'CollabAgentToolCall':
			yield* agentEvents(source, item, item.id);
			return;
		case 'McpToolCall':
		case 'CommandExecution':
		case 'FileChange': {
			const completion: Writable<ToolCompletion> = {
				...source,
				kind: 'completion',
				toolUseId: item.id,
				name: item.type,
			};
			const output = operationOutput(item, blobs);
			if (output.length > 0) completion.output = output;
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
						const actions = item.parsed_cmd
							.values()
							.filter(command => command.type === 'read')
							.map(({ path }) => readAction(path, item.cwd))
							.toArray();
						if (actions.length > 0) completion.actions = actions;
					}
					break;
				case 'FileChange':
					if (typeof item.changes !== 'undefined') completion.input = item.changes;
					break;
			}

			yield completion;
		}
	}
}

interface ToolOperation {
	readonly type: 'McpToolCall' | 'CommandExecution' | 'FileChange';
}

/** An operation without a reported output gives no part. */
function operationOutput(item: Extract<Operation, ToolOperation>, blobs: Blobs): OutputPart[] {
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

function texts(...outputs: readonly (string | null | undefined)[]) {
	const parts: OutputPart[] = [];
	for (const text of outputs) {
		if (typeof text === 'string') parts.push({ type: 'text', text });
	}
	return parts;
}

interface AgentOperation {
	readonly type: 'SubAgentActivity' | 'CollabAgentToolCall';
}

function* agentEvents(
	source: Observation,
	item: Extract<Operation, AgentOperation>,
	toolUseId: string,
) {
	if (item.type === 'SubAgentActivity') {
		const { agent_thread_id: agentId, kind: phase } = item;
		if (typeof agentId !== 'string' || typeof phase !== 'string') return;

		const agent = { ...source, kind: 'agent' as const, agentId };

		switch (phase) {
			case 'started':
				yield { ...agent, phase, nativePhase: phase, toolUseId } satisfies TraceEvent;
				return;
			case 'completed':
				yield { ...agent, phase } satisfies TraceEvent;
				return;
			case 'interacted':
			case 'interrupted':
				yield { ...agent, phase, toolUseId } satisfies TraceEvent;
				return;
			default:
				return;
		}
	}

	if (item.tool !== 'spawn_agent' || item.status !== 'completed') return;

	const receivers = item.receiver_thread_ids;
	if (typeof receivers === 'undefined' || receivers === null) return;
	for (const [block, agentId] of receivers.entries()) {
		yield {
			...source,
			position: { ...source.position, block },
			kind: 'agent',
			phase: 'started',
			nativePhase: item.status,
			agentId,
			toolUseId,
		} satisfies TraceEvent;
	}
}

interface ViewedFiles {
	readonly blobs: Blobs;
	/** The path of each viewed image by its call ID. */
	readonly viewed: Map<string, string>;
	/** The ID of each thread by the path that Codex gives it. */
	readonly senders: ReadonlyMap<string, string>;
}

function* responseEvents(
	source: Observation,
	item: Response,
	{ blobs, viewed, senders }: ViewedFiles,
) {
	switch (item.type) {
		case 'reasoning':
		case 'agent_message':
		case 'message': {
			const role = roleOf(item);
			if (role === null) return;

			const origin = originOf(item, senders);
			let block = 0;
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
						...source,
						position: { ...source.position, block },
						kind: 'content',
						role,
						...metadata({ messageId: item.id }),
						...origin,
						content: contentOf(part, type, blobs),
					} satisfies TraceEvent;
					++block;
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
		case 'custom_tool_call':
			yield {
				...source,
				kind: 'request' as const,
				toolUseId: id,
				name: item.name,
				...metadata({ namespace: item.namespace }),
				format: 'text' as const,
				input: item.input,
			};
			break;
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
	blobs: Blobs,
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
	blobs: Blobs,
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
