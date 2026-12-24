import type { Agent, AgentInfo, EvidenceGap, SessionInfo, Step, Trace } from '@ascendo/core';
import type { Writable } from 'type-fest';

export const NORMALIZATION_VERSION = 6;

export interface SessionIndex {
	readonly session: SessionInfo;
	readonly main?: string | undefined;
	readonly agents: readonly AgentInfo[];
	readonly gaps: readonly EvidenceGap[];
}

export interface TraceInput extends SessionIndex {
	readonly transcript: readonly Step[];
}

export function createTrace({ session, main, transcript, agents: known, gaps }: TraceInput) {
	const index = new AgentIndex(transcript);
	const agents = new Map(known.values().map(info => [info.id, indexedAgent(info, index)]));
	const trace: Writable<Trace> = {
		session,
		transcript,
		agents,
		gaps,
		before: (a, b) => isBefore(agents, a, b),
	};

	if (typeof main === 'undefined') return Object.freeze(trace);

	trace.main = main;
	const reply = replyOf(main, transcript);
	if (typeof reply !== 'undefined') trace.reply = reply;
	return Object.freeze(trace);
}

/** Groups the transcript by agent on the first use. Most Graders never ask for it. */
class AgentIndex {
	readonly #transcript: readonly Step[];
	#byAgent: ReadonlyMap<string | undefined, readonly Step[]> | undefined;

	constructor(transcript: readonly Step[]) {
		this.#transcript = transcript;
	}

	of(id: string) {
		this.#byAgent ??= Map.groupBy(this.#transcript, ({ agentId }) => agentId);
		return this.#byAgent.get(id) ?? [];
	}
}

/** The steps of the agent are looked up only when a Grader asks for them. */
// oxlint-disable-next-line slopstopper/prefer-class-over-factory -- a class would repeat every field of the agent
function indexedAgent(info: AgentInfo, index: AgentIndex) {
	return {
		...info,
		get transcript() {
			return index.of(info.id);
		},
	} satisfies Agent;
}

function isBefore(agents: ReadonlyMap<string, AgentInfo>, a: Step, b: Step) {
	const { end } = a.order;
	const { start } = b.order;
	if (
		typeof end === 'undefined' ||
		typeof a.agentId === 'undefined' ||
		typeof b.agentId === 'undefined'
	) {
		return false;
	}
	if (a.agentId === b.agentId) return end < start;

	// Each horizon holds everything that the ones before it hold.
	const horizon = agents.get(b.agentId)?.horizons.findLast(({ order }) => order < start);
	const observed = horizon?.agents[a.agentId];
	return typeof observed !== 'undefined' && end <= observed;
}

/** The text of the last reply. Absent when the agent did something else in that reply or after it. */
function replyOf(main: string, transcript: readonly Step[]) {
	let reply: string | undefined;
	let replyId: string | undefined;
	for (let index = transcript.length - 1; index >= 0; --index) {
		const step = transcript[index];
		if (typeof step === 'undefined' || step.agentId !== main || step.withdrawn === true) {
			continue;
		}
		// oxlint-disable-next-line slopstopper/prefer-switch -- a `continue` skips the step and not the switch
		if (step.type === 'thinking' || step.type === 'compaction') continue;
		// The harness can add instructions after the answer.
		// oxlint-disable-next-line slopstopper/prefer-switch -- as above
		if (step.type === 'message' && step.from === 'system') continue;
		// An operation of a script can start after the answer.
		if (step.type === 'tool' && step.requested !== true) continue;

		// The step belongs to an earlier reply.
		if (
			typeof reply !== 'undefined' &&
			(typeof replyId === 'undefined' || step.replyId !== replyId)
		) {
			break;
		}
		if (step.type !== 'message' || step.from !== 'assistant') return;
		if (typeof step.error !== 'undefined') return;
		if (typeof step.phase !== 'undefined' && step.phase !== 'final_answer') {
			// One reply can hold a progress note before its answer.
			if (typeof reply === 'undefined') return;
			break;
		}

		reply = typeof reply === 'undefined' ? step.text : `${step.text}\n\n${reply}`;
		({ replyId } = step);
	}
	return reply;
}
