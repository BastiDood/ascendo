import type { Writable } from 'type-fest';

import type { Message } from '#contract/grade.ts';
import type {
	Activity,
	ServerTool,
	ToolActivity,
	Trace,
	TraceEvent,
	ToolCompletion,
	ToolExecution,
	Thread,
} from '#contract/trace.ts';

export const NORMALIZATION_VERSION = 4;

interface TraceInput extends Pick<Trace, 'messages' | 'skills' | 'calls' | 'dispatches'> {
	readonly main?: string | undefined;
	readonly activity: Activity;
}

export function createTrace({ activity, main, messages, skills, calls, dispatches }: TraceInput) {
	const { threads, agents } = indexThreads(activity.threads, main);
	const { events, toolUses } = correlate(activity.events, dispatches);

	const trace: Writable<Trace> = {
		messages,
		threads,
		agents,
		events,
		toolUses,
		executions: indexExecutions(events, toolUses),
		calls,
		skills,
		gaps: activity.gaps,
		dispatches: dispatches.toSorted(({ dispatch: a }, { dispatch: b }) => a - b),
		compare,
	};

	const reply = findReply(messages);
	if (typeof reply === 'string') trace.reply = reply;
	if (typeof main === 'string') trace.main = main;

	return Object.freeze(trace);
}

function indexThreads(records: Activity['threads'], main: Trace['main']) {
	const threads = new Map(records.map(thread => [thread.id, thread]));
	const agents = new Map<string, Thread>();
	for (const [id, thread] of threads) {
		if (
			id !== main &&
			(typeof main === 'string' ||
				typeof thread.parentId === 'string' ||
				typeof thread.parentToolUseId === 'string')
		) {
			agents.set(id, thread);
		}
	}

	return { threads, agents };
}

/** Join only within the issuing thread. Never match arguments, display names, or arrival times. */
function correlate(records: Activity['events'], dispatches: Trace['dispatches']) {
	const events = new Map<string, TraceEvent>();
	const completions = new Map<string, ToolCompletion[]>();

	const toolUses = new Map<string, ToolActivity>();
	const scoped = new Map<string, number>();
	const requests = new Map<string, number>();
	const byId = Map.groupBy(dispatches, ({ toolUseId }) => toolUseId);

	for (const event of records) {
		const { source, line, block } = event.position;
		const id = JSON.stringify([source.kind === 'log' ? null : source.id, line, block]);
		if (events.has(id)) throw new TypeError(`Repeated event position ${id}.`);
		events.set(id, event);

		if (event.kind === 'request') {
			const key = JSON.stringify([event.threadId, event.toolUseId]);
			scoped.set(key, (scoped.get(key) ?? 0) + 1);
			requests.set(event.toolUseId, (requests.get(event.toolUseId) ?? 0) + 1);
		}

		if (event.kind !== 'completion' || typeof event.threadId === 'undefined') continue;

		const key = JSON.stringify([event.threadId, event.toolUseId]);
		completions.getOrInsert(key, []).push(event);
	}

	for (const [id, request] of events) {
		if (request.kind !== 'request') continue;

		const key = JSON.stringify([request.threadId, request.toolUseId]);
		const unique = scoped.get(key) === 1;
		const results = unique ? (completions.get(key) ?? []) : [];
		const linked = byId
			.get(request.toolUseId)
			?.filter(call =>
				typeof call.threadId === 'undefined'
					? requests.get(request.toolUseId) === 1
					: unique && call.threadId === request.threadId,
			);
		const identity = resolveTool(results, linked ?? [], request.mcp);
		toolUses.set(id, { request, completions: results, ...identity });
	}

	return { events, toolUses };
}

/** A model-facing output alone can report a rejected request. Require a named operation or a result status. */
function indexExecutions(events: Trace['events'], uses: Trace['toolUses']) {
	const linked = new Map<ToolCompletion, ToolActivity>();
	for (const use of uses.values()) {
		for (const result of use.completions) linked.set(result, use);
	}

	const executions = new Map<string, ToolExecution>();
	for (const [id, result] of events) {
		if (result.kind !== 'completion') continue;
		if (typeof result.name === 'undefined' && typeof result.success === 'undefined') continue;

		const use = linked.get(result);
		const name = result.name ?? use?.request.name;
		if (typeof name === 'undefined') continue;

		const execution: Writable<ToolExecution> = { ...result, name };
		if (typeof use !== 'undefined') {
			execution.request = use.request;
			if (typeof result.input === 'undefined') execution.input = use.request.input;
			if (typeof use.mcp !== 'undefined') execution.mcp ??= use.mcp;
			if (typeof use.request.actions !== 'undefined') {
				execution.actions ??= use.request.actions;
			}
		}

		executions.set(id, execution);
	}

	return executions;
}

/** A conflict rules out the dispatch link. The request still owns its explicit identity. */
function resolveTool(
	completions: readonly ToolCompletion[],
	dispatches: Trace['dispatches'],
	declared?: ServerTool,
) {
	let mcp = declared;
	for (const { server, tool } of toolIdentities(completions, dispatches)) {
		if (typeof mcp !== 'undefined' && (mcp.server !== server || mcp.tool !== tool)) {
			return typeof declared === 'undefined'
				? { dispatches: [] }
				: { dispatches: [], mcp: declared };
		}
		mcp ??= { server, tool };
	}

	return typeof mcp === 'undefined' ? { dispatches } : { dispatches, mcp };
}

function* toolIdentities(completions: readonly ToolCompletion[], dispatches: Trace['dispatches']) {
	for (const { mcp } of completions) {
		if (typeof mcp !== 'undefined') yield mcp;
	}
	yield* dispatches;
}

function compare({ position: left }: TraceEvent, { position: right }: TraceEvent) {
	if (
		left.source.kind !== right.source.kind ||
		(left.source.kind === 'transcript' &&
			right.source.kind === 'transcript' &&
			left.source.id !== right.source.id)
	) {
		return 'unknown';
	}

	const difference = left.line === right.line ? left.block - right.block : left.line - right.line;
	if (difference === 0) return 'same';
	return difference < 0 ? 'before' : 'after';
}

interface CalledServer {
	readonly id: string;
	readonly tools: readonly { readonly name: string }[];
}

type ServerCalls<Call> = Readonly<Record<string, readonly Call[]>>;

/**
 * The calls of a session for each server of the suite. They are keyed by server ID and then by tool
 * name. A server that the session did not get records no call. Each of its tools thus has an empty
 * list.
 */
export function suiteCalls<Call>(
	servers: Iterable<CalledServer>,
	calls: Readonly<Record<string, ServerCalls<Call>>>,
) {
	return Object.fromEntries(
		Iterator.from(servers).map(({ id, tools }) => {
			const idle: ServerCalls<Call> = Object.fromEntries(tools.map(({ name }) => [name, []]));
			return [id, calls[id] ?? idle] as const;
		}),
	);
}

function findReply(messages: readonly Message[]) {
	const last = messages.at(-1);
	if (last?.role !== 'assistant' || typeof last.error === 'string') return;
	if (typeof last.phase !== 'undefined' && last.phase !== 'final_answer') return;

	const texts: string[] = [];
	for (const part of last.parts) {
		switch (part.type) {
			case 'tool_use':
				return;
			case 'text':
				texts.push(part.text);
				break;
			case 'thinking':
			case 'tool_result':
				break;
		}
	}

	if (texts.length > 0) return texts.join('\n\n');
}
