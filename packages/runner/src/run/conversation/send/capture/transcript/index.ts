import { metadata } from '@ascendo/adapter/evidence';
import type { AgentInfo, CallRecord, ServerCall, SkillRun, Step, ToolStep } from '@ascendo/core';
import type {
	ContentRecord,
	Invoked,
	SessionRecord,
	Thread,
	ThreadRecord,
	ToolCompletion,
	ToolRequest,
} from '@ascendo/core/harness';
import { ascending } from 'd3-array';
import type { Writable } from 'type-fest';

import { Causality } from './causality.ts';
import type { ReplyDraft, StepDraft, ToolDraft } from './draft.ts';
import { merged, Timeline } from './timeline.ts';

const NONE: readonly Thread[] = [];

type Calls = Readonly<
	Record<string, Readonly<Record<string, readonly CallRecord<unknown, unknown>[]>>>
>;

/** A Fake Server call without the tool call that it came from. */
interface UnlinkedCall {
	readonly mcp: NonNullable<ToolStep['mcp']>;
	readonly call: ServerCall;
}

/** What only the end of the session tells. */
interface FinishedSession {
	/** Absent when the session never started. */
	readonly main: string | undefined;
	readonly threads: readonly Thread[];
	readonly invoked: Iterable<Invoked>;
	/** The calls of each Fake Server by tool. */
	readonly calls: Calls;
}

/**
 * Joins the records of a session into one transcript. A tool call becomes one step from its request to
 * its result. The threads merge by time. The steps of one agent always keep their own order.
 */
export class TranscriptBuilder {
	readonly #timelines = new Map<string | undefined, Timeline>();
	/** The tool steps of every agent by ID. */
	readonly #tools = new Map<string, ToolDraft>();
	/** The calls that send a message to another agent and that agent where the harness names it. */
	readonly #sends = new Map<StepDraft, string | null>();
	/** The call that each message ends. */
	readonly #ended = new Map<StepDraft, string>();
	/** The harness can report the end of an agent before the last records of that agent. */
	readonly #ends = new Timeline();
	readonly #statuses = new Map<string, NonNullable<AgentInfo['status']>>();
	#arrivals = 0;
	/** The time of the current record. It is empty when the record has none. */
	#time = '';
	/** The last known time of any record. */
	#latest = '';

	add(record: SessionRecord) {
		const { timestamp = null } = record;
		if (timestamp === null) {
			this.#time = '';
		} else {
			this.#time = timestamp;
			this.#latest = timestamp;
		}

		switch (record.kind) {
			case 'request':
				this.#request(record);
				break;
			case 'completion':
				this.#complete(record);
				break;
			case 'content': {
				const step = contentStep(record);

				if (typeof record.ends !== 'undefined') this.#ended.set(step, record.ends);
				this.#push(step, record.threadId);
				break;
			}
			case 'thread':
				this.#follow(record);
				break;
			case 'system':
				this.#push(
					{
						...baseOf(record),
						type: 'message',
						from: 'system',
						label: record.label,
						text: record.text,
						...metadata({ receivedAt: record.timestamp }),
					},
					record.threadId,
				);
				break;
			// The transcript holds only what a thread did.
			case 'hidden':
			case 'hook':
				break;
			case 'compaction':
				this.#push(
					{
						...baseOf(record),
						type: 'compaction',
						...metadata({
							startedAt: record.startedAt,
							compactedAt: record.timestamp,
						}),
					},
					record.threadId,
				);
				break;
		}
	}

	finish({ main, threads, invoked, calls }: FinishedSession) {
		this.#attach(calls);
		const { transcript, causality } = this.#sequence(main, threads);
		const byThread = Map.groupBy(invoked, ({ threadId = main }) => threadId);
		return {
			transcript,
			agents: threads.map(thread =>
				agentOf(thread, {
					status: this.#statuses.get(thread.id),
					invoked: byThread.get(thread.id) ?? [],
					horizons: causality.horizonsOf(thread.id),
				}),
			),
		};
	}

	/** Numbers each start and each result in one reading order and follows what each agent learns. */
	#sequence(main: string | undefined, threads: readonly Thread[]) {
		const agents = new Map(threads.values().map(thread => [thread.id, thread]));
		const started = Map.groupBy(threads, ({ parentToolUseId }) => parentToolUseId);
		const causality = new Causality();
		const transcript: Step[] = [];
		let order = 0;
		for (const { step, time } of merged([...this.#timelines.values(), this.#ends])) {
			if (step.type === 'end') {
				causality.end(step.agentId, order);
				continue;
			}

			++order;
			const { agentId } = step;
			const children = step.type === 'tool' ? (started.get(step.id) ?? NONE) : NONE;

			if (step.order.start > 0) {
				// An operation can go on after the agent got a first output.
				if (
					step.type === 'tool' &&
					typeof step.endedAt !== 'undefined' &&
					step.endedAt > time
				) {
					continue;
				}

				step.order.end = order;
				if (typeof agentId === 'undefined') continue;
				for (const { id } of children) causality.join(agentId, id, order);
				continue;
			}

			step.order.start = order;
			if (step.type !== 'tool') step.order.end = order;

			const placed = authored(step, main, agents);
			transcript.push(placed);
			if (typeof agentId === 'undefined') continue;

			const ended = started.get(this.#ended.get(step) ?? '') ?? NONE;
			if (ended.length > 0) {
				for (const { id } of ended) causality.join(agentId, id, order);
			} else if (placed.type === 'message' && placed.from === 'agent') {
				causality.receive(agentId, placed.senderId, order);
			}

			const receiver = this.#sends.get(step);
			if (typeof receiver !== 'undefined') causality.send(agentId, order, receiver);
			else if (isAnswer(placed)) causality.answer(agentId, order);
			for (const { id, parentId } of children) {
				if (parentId === agentId) causality.start(agentId, id, order);
			}
		}
		return { transcript, causality };
	}

	#request({ kind: _, relays: __, threadId, toolUseId: id, sends, ...request }: ToolRequest) {
		const { messageId, timestamp, ...asked } = request;
		const step: ToolDraft = {
			...baseOf({ threadId, messageId }),
			type: 'tool',
			id,
			requested: true,
			...metadata({ requestedAt: timestamp }),
			...asked,
		};

		if (sends === true) this.#sends.set(step, null);
		this.#timeline(threadId).tools.set(id, step);
		this.#tools.set(id, step);
		this.#push(step, threadId);
	}

	#complete(completion: ToolCompletion) {
		const { threadId, toolUseId: id, timestamp, name } = completion;
		const timeline = this.#timeline(threadId);
		const known = timeline.tools.get(id);
		if (typeof name === 'undefined') {
			if (typeof known === 'undefined') return;

			const { output } = completion;

			if (known.completed === true) {
				if (typeof output !== 'undefined') known.shown = output;
			} else {
				report(known, completion);
			}
			if (typeof timestamp !== 'undefined') known.returnedAt ??= timestamp;
			timeline.push({ step: known, time: this.#time, arrival: ++this.#arrivals });
			return;
		}

		const { startedAt, endedAt } = completion;
		const times = metadata({ startedAt, endedAt });

		if (typeof known !== 'undefined') {
			// The agent already got a first output of an operation that went on.
			if (typeof known.output !== 'undefined') known.shown = known.output;
			report(known, completion);
			known.completed = true;
			Object.assign(known, times);
			return;
		}

		const step: ToolDraft = {
			...baseOf({ threadId }),
			type: 'tool',
			id,
			name,
			completed: true,
			...times,
		};
		report(step, completion);
		timeline.tools.set(id, step);
		this.#tools.set(id, step);
		timeline.insert({ step, time: startedAt ?? this.#latest, arrival: ++this.#arrivals });
		timeline.push({ step, time: endedAt ?? this.#latest, arrival: ++this.#arrivals });
	}

	#follow(record: ThreadRecord) {
		const { childId, phase, timestamp: time = this.#latest } = record;
		switch (phase) {
			case 'started':
				this.#reach(record, 'spawn_agent');
				break;
			case 'messaged':
				this.#reach(record, 'send_message');
				break;
			case 'completed':
			case 'failed':
			case 'stopped':
			case 'interrupted':
				this.#statuses.set(childId, phase);
				this.#ends.insert({
					step: { type: 'end', agentId: childId },
					time,
					arrival: ++this.#arrivals,
				});
				break;
		}
	}

	/**
	 * Links the call to the agent that it reached. A script can start an agent or send to one without a
	 * request of the model. That is a step of its own.
	 */
	#reach(
		{
			threadId,
			childId,
			toolUseId: id,
			timestamp,
		}: Pick<ThreadRecord, 'threadId' | 'childId' | 'toolUseId' | 'timestamp'>,
		name: string,
	) {
		if (typeof id === 'undefined') return;

		const known = this.#tools.get(id);
		if (typeof known !== 'undefined') {
			this.#sends.set(known, childId);
			return;
		}
		// An agent can report its own start. The call is then still to come.
		if (threadId === childId) return;

		const step: ToolDraft = {
			...baseOf({ threadId }),
			type: 'tool',
			id,
			name,
			...metadata({ startedAt: timestamp }),
		};
		this.#timeline(threadId).tools.set(id, step);
		this.#tools.set(id, step);
		this.#sends.set(step, childId);
		this.#push(step, threadId);
	}

	/** Every Fake Server call names the tool call that it came from. */
	#attach(calls: Calls) {
		const unlinked: UnlinkedCall[] = [];
		for (const [server, listing] of Object.entries(calls)) {
			for (const [tool, records] of Object.entries(listing)) {
				for (const { threadId, toolUseId = '', ...call } of records) {
					const step =
						typeof threadId === 'undefined'
							? this.#tools.get(toolUseId)
							: this.#timelines.get(threadId)?.tools.get(toolUseId);
					if (typeof step === 'undefined') {
						unlinked.push({ mcp: { server, tool }, call });
						continue;
					}
					step.call = call;
					step.mcp ??= { server, tool };
				}
			}
		}

		// The calls lie by server and by tool. The agent mixed them.
		unlinked.sort(({ call: { dispatch: a } }, { call: { dispatch: b } }) => ascending(a, b));
		for (const { mcp, call } of unlinked) {
			this.#time = call.dispatchedAt;
			this.#push(unlinkedStep(mcp, call));
		}
	}

	#push(step: StepDraft, threadId?: string) {
		this.#timeline(threadId).push({ step, time: this.#time, arrival: ++this.#arrivals });
	}

	#timeline(threadId: string | undefined) {
		return this.#timelines.getOrInsertComputed(threadId, () => new Timeline());
	}
}

function contentStep(record: ContentRecord): StepDraft {
	const { role, content, phase, error, prompt, sender, queuedAt, timestamp } = record;
	const { writingStartedAt } = record;
	const base = baseOf(record);
	const written = metadata({ writingStartedAt, writtenAt: timestamp });
	const received = metadata({ queuedAt, receivedAt: timestamp });
	switch (content.type) {
		case 'blob':
		case 'opaque':
			return role === 'assistant'
				? { ...base, type: 'attachment', from: role, file: content, ...written }
				: {
						...base,
						type: 'attachment',
						from: inputAuthor(prompt),
						file: content,
						...received,
					};
		case 'thinking':
			return { ...base, type: 'thinking', text: content.text, ...written };
		case 'reasoning_summary':
			return { ...base, type: 'thinking', text: content.text, summary: true, ...written };
		case 'text': {
			const { text } = content;

			if (role !== 'user') {
				const reply: ReplyDraft = {
					...base,
					type: 'message',
					from: role,
					text,
					...written,
				};
				if (typeof phase !== 'undefined') reply.phase = phase;
				if (typeof error !== 'undefined') reply.error = error;
				return reply;
			}
			return typeof sender === 'undefined'
				? { ...base, type: 'message', from: inputAuthor(prompt), text, ...received }
				: {
						...base,
						type: 'message',
						from: 'agent',
						senderId: sender,
						text,
						...received,
					};
		}
	}
}

function inputAuthor(prompt?: true) {
	return prompt === true ? 'user' : 'harness';
}

function baseOf({ threadId, messageId, withdrawn }: RecordOrigin) {
	const base: Pick<StepDraft, 'order' | 'agentId' | 'replyId' | 'withdrawn'> = {
		order: { start: 0 },
	};
	if (typeof threadId !== 'undefined') base.agentId = threadId;
	if (typeof messageId !== 'undefined') base.replyId = messageId;
	if (typeof withdrawn !== 'undefined') base.withdrawn = withdrawn;
	return base;
}

/** The prompt of a subagent comes from its parent. A background task is no agent. */
function authored(
	step: StepDraft,
	main: string | undefined,
	agents: ReadonlyMap<string, Thread>,
): Step {
	if (step.type !== 'message') return step;

	switch (step.from) {
		case 'agent': {
			if (agents.has(step.senderId)) return step;

			const { senderId: _, ...rest } = step;
			return { ...rest, from: 'harness' };
		}
		case 'user': {
			if (step.agentId === main) return step;

			const thread = agents.get(step.agentId ?? '');
			const senderId = thread?.parentId;
			return typeof senderId === 'undefined'
				? { ...step, from: 'harness' }
				: { ...step, from: 'agent', senderId };
		}
		case 'assistant':
		case 'harness':
		case 'system':
			return step;
	}
}

/** A final answer goes to whoever started the agent. */
function isAnswer(step: Step) {
	return (
		step.type === 'message' &&
		step.from === 'assistant' &&
		step.withdrawn !== true &&
		(typeof step.phase === 'undefined' || step.phase === 'final_answer')
	);
}

/** What a completion tells of the operation. */
function report(
	step: ToolDraft,
	{
		input,
		output,
		details,
		reads,
		mcp,
		success,
		status,
		exitCode,
		permission,
		truncated,
		interrupted,
	}: ToolCompletion,
) {
	// The request holds the input as the model wrote it.
	if (typeof input !== 'undefined') step.input ??= input;
	if (typeof output !== 'undefined') step.output = output;
	if (typeof details !== 'undefined') step.details = details;
	if (typeof reads !== 'undefined') step.reads ??= reads;
	if (typeof mcp !== 'undefined') step.mcp ??= mcp;
	if (typeof success !== 'undefined') {
		step.success = success;
		step.completed = true;
	}
	if (typeof status !== 'undefined') step.status = status;
	if (typeof exitCode !== 'undefined') step.exitCode = exitCode;
	if (typeof permission !== 'undefined') step.permission = permission;
	if (typeof truncated !== 'undefined') step.truncated = truncated;
	if (typeof interrupted !== 'undefined') step.interrupted = interrupted;
}

/** Without the tool call, the agent and the place of the call stay unknown. */
function unlinkedStep(mcp: NonNullable<ToolStep['mcp']>, call: ServerCall) {
	const { tool: name } = mcp;
	const { dispatch, input } = call;
	return {
		order: { start: 0 },
		type: 'tool',
		id: `call-${dispatch}`,
		name,
		mcp,
		input,
		call,
	} satisfies ToolDraft;
}

interface RecordOrigin {
	readonly threadId?: string | undefined;
	readonly messageId?: string | undefined;
	readonly withdrawn?: true | undefined;
}

interface AgentFacts extends Pick<AgentInfo, 'horizons'> {
	readonly status: AgentInfo['status'] | undefined;
	readonly invoked: Iterable<Invoked>;
}

function agentOf(
	{ parentToolUseId, agent: kindOfAgent, usage, ...thread }: Thread,
	{ status, invoked, horizons }: AgentFacts,
) {
	const skills: SkillRun[] = [];
	for (const { kind, plugin, name } of invoked) {
		if (kind !== 'skill') continue;
		skills.push(typeof plugin === 'undefined' ? { name } : { plugin, name });
	}

	const agent: Writable<AgentInfo> = { ...thread, skills, horizons };
	if (typeof kindOfAgent !== 'undefined') agent.name = kindOfAgent;
	if (typeof parentToolUseId !== 'undefined') agent.startedBy = parentToolUseId;
	if (typeof status !== 'undefined') agent.status = status;
	if (typeof usage !== 'undefined') agent.usage = Object.fromEntries(usage);
	return agent satisfies AgentInfo;
}
