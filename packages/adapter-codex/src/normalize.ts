import { metadata, readAction } from '@ascendo/adapter/evidence';
import type {
	AgentEvent,
	NativeSources,
	Observation,
	EvidenceGap,
	ToolInput,
	Thread,
	ToolRequest,
	ToolCompletion,
	TraceEvent,
} from '@ascendo/core';
import type { JsonValue, Writable } from 'type-fest';

import { entryOrigin, type Operation, type Response, type CodexEntry } from './entries.ts';

interface RolloutEntries {
	readonly id: string;
	readonly inherited: number | undefined;
	readonly entries: readonly CodexEntry[];
}

/** SDK item IDs are local display IDs. Only native histories retain model call IDs across threads. */
export async function normalize({ main, transcripts }: NativeSources<CodexEntry>) {
	const rollouts = await Promise.all(
		transcripts
			.values()
			.map(async ({ id, inherited, read }) => ({ id, inherited, entries: await read() })),
	);

	return codexActivity(rollouts, main);
}

export function codexActivity(rollouts: readonly RolloutEntries[], main?: string) {
	const index = new ThreadIndex(rollouts, main);
	const events: TraceEvent[] = [];
	for (const { id, inherited, entries } of rollouts) {
		if (typeof inherited === 'undefined') continue;

		for (const event of rolloutEvents(id, entries, inherited)) {
			events.push(event);
			if (event.kind === 'agent' && event.phase === 'started') {
				index.recordSpawn(id, event);
			}
		}
	}

	return { events, threads: index.threads.values().toArray(), gaps: index.gaps };
}

/** Index every captured thread before linking spawns across independent rollouts. */
class ThreadIndex {
	readonly threads = new Map<string, Writable<Thread>>();
	readonly gaps: EvidenceGap[] = [];

	constructor(rollouts: readonly RolloutEntries[], main?: string) {
		for (const { id, entries, inherited } of rollouts) {
			const thread: Writable<Thread> = { id };
			const [header] = entries;
			if (header?.kind === 'session_meta') {
				const { payload } = header;
				Object.assign(
					thread,
					metadata({
						parentId: payload.parent_thread_id,
						agent: payload.agent_role,
						path: payload.agent_path,
						forkedFrom: payload.forked_from_id,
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

	recordSpawn(parentId: string, { agentId: id, toolUseId }: AgentEvent) {
		if (!this.threads.has(id)) this.gaps.push({ kind: 'missing-transcript', threadId: id });

		const child: Writable<Thread> = this.threads.getOrInsert(id, { id });
		child.parentId ??= parentId;
		if (child.parentId === parentId && typeof toolUseId === 'string') {
			child.parentToolUseId = toolUseId;
		}
	}
}

function* rolloutEvents(id: string, entries: RolloutEntries['entries'], inherited: number) {
	for (const [index, row] of entries.entries()) {
		if (entryOrigin(index, inherited) !== 'owned') continue;
		switch (row.kind) {
			case 'response_item':
			case 'event_msg':
				break;
			case 'item.started':
			case 'item.updated':
			case 'item.completed':
			case 'unknown':
			case 'session_meta':
				continue;
		}

		const source: Observation = {
			threadId: id,
			position: { source: { kind: 'transcript', id }, line: index + 1, block: 0 },
			...metadata({ timestamp: row.timestamp }),
		};

		if (row.kind === 'response_item') {
			yield* responseEvents(source, row.item);
			continue;
		}

		yield* operationEvents(source, row.event, row.item);
	}
}

interface CompletedKind {
	readonly kind: 'event_msg';
}
type CompletedEntry = Extract<CodexEntry, CompletedKind>;

function* operationEvents(
	position: Observation,
	{
		turn_id: turnId,
		started_at_ms: startedAtMs,
		completed_at_ms: completedAtMs,
		item: output,
	}: CompletedEntry['event'],
	item: CompletedEntry['item'],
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
		case 'WebSearch':
			yield {
				...source,
				kind: 'completion',
				toolUseId: item.id,
				name: item.type,
				input: { query: item.query, action: item.action },
				output,
			} satisfies TraceEvent;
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
				output,
			};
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

function* responseEvents(source: Observation, item: Response) {
	switch (item.type) {
		case 'reasoning':
		case 'message': {
			const thinking = item.type === 'reasoning';
			const role = thinking ? 'assistant' : item.role;
			switch (role) {
				case 'assistant':
				case 'user':
					break;
				default:
					return;
			}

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
						content: part.type === 'native' ? part : { type, text: part.text },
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
				output: item.output,
			};
			break;
	}
}

function parseArguments(text: string): ToolInput {
	let input: JsonValue;
	try {
		// oxlint-disable-next-line typescript/no-unsafe-assignment -- the JSON parser produces a JSON value
		input = JSON.parse(text);
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		// The model can issue a malformed request before the Harness reports a Tool error.
		return { format: 'invalid-json', input: text, inputText: text };
	}

	return { format: 'json', inputText: text, input };
}
