import type { EvidenceGap, Trace } from '#contract/trace.ts';

import { unavailable } from './assertion.ts';

interface ById {
	readonly agentId: string;
}

interface ByName {
	readonly agent: string;
}

interface Delegated {
	/** Any subagent at any depth. An ordered check stays in one agent. */
	readonly delegated: true;
}

export type AgentSelector = 'all' | 'main' | ById | ByName | Delegated;

/** All steps include those whose agent is unknown. */
export type Selection = 'all' | ReadonlySet<string>;

/** Absent when the trace knows no such agent. */
export function selectAgents(
	{ agents, main }: Pick<Trace, 'agents' | 'main'>,
	within: AgentSelector,
) {
	if (agents.size === 0) return;
	if (within === 'all') return within;

	if (within === 'main' || 'agentId' in within) {
		const id = within === 'main' ? main : within.agentId;
		if (typeof id === 'undefined' || !agents.has(id)) return;
		return new Set([id]);
	}

	const selection = new Set<string>();
	for (const { id, name } of agents.values()) {
		if (id !== main && ('delegated' in within || name === within.agent)) selection.add(id);
	}

	if (selection.size > 0) return selection;
}

export function missing(trace: Trace, within: AgentSelector) {
	return unavailable(gapReason(trace, within) ?? 'No matching agent was observed.');
}

export function gapReason(trace: Trace, within: AgentSelector) {
	let reason: string | undefined;
	for (const gap of trace.gaps) {
		if (!affects(trace, within, gap)) continue;

		const detail = describeGap(gap);
		reason = typeof reason === 'undefined' ? detail : `${reason} ${detail}`;
	}

	return reason;
}

function describeGap(gap: EvidenceGap) {
	switch (gap.kind) {
		case 'missing-main-agent':
			return 'No main agent ID.';
		case 'unknown-agent':
			return `No agent ID for the tool call \`${gap.toolUseId}\`.`;
		case 'missing-transcript':
			return `Missing transcript of the agent \`${gap.agentId}\`.`;
		case 'unknown-history-boundary':
			return `No inherited boundary of the agent \`${gap.agentId}\`.`;
		case 'unlinked-transcript':
			return `No stream identity for the transcript \`${gap.agentId}\`.`;
	}
}

export function isSelected(selection: Selection, id?: string) {
	return selection === 'all' || (typeof id !== 'undefined' && selection.has(id));
}

/** Whether the selection lacks evidence. An absence then proves nothing. */
export function hasGap(
	trace: Trace,
	within: AgentSelector,
	evidence: 'steps' | 'children' = 'steps',
) {
	return trace.gaps.some(
		gap =>
			(evidence === 'children' && gap.kind === 'unknown-agent') ||
			affects(trace, within, gap),
	);
}

function affects(
	{ agents, main }: Pick<Trace, 'agents' | 'main'>,
	within: AgentSelector,
	gap: EvidenceGap,
) {
	if (within === 'all') return true;
	if (typeof within === 'object' && 'delegated' in within) {
		return !('agentId' in gap) || gap.agentId !== main;
	}

	if (typeof within !== 'object' || !('agent' in within)) {
		const id = within === 'main' ? main : within.agentId;
		return 'agentId' in gap ? gap.agentId === id : gap.kind === 'unknown-agent' && id !== main;
	}

	if (!('agentId' in gap)) return true;

	const agent = agents.get(gap.agentId);
	return typeof agent?.name === 'undefined' || agent.name === within.agent;
}
