import type { EvidenceGap, Trace } from '#contract/trace.ts';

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

/** The IDs of the selected agents. `all` also covers the steps of an unknown agent. */
export type Selection = 'all' | ReadonlySet<string>;

/** Absent when the trace knows no such agent. */
export function selectAgents(
	{ agents, main }: Trace,
	within: AgentSelector,
): Selection | undefined {
	if (agents.size === 0) return;
	if (within === 'all') return within;

	if (within === 'main' || 'agentId' in within) {
		const id = within === 'main' ? main : within.agentId;
		if (typeof id === 'string' && agents.has(id)) return new Set([id]);
		return;
	}

	const selection = new Set<string>();
	for (const { id, name } of agents.values()) {
		if (id !== main && ('delegated' in within || name === within.agent)) selection.add(id);
	}

	if (selection.size > 0) return selection;
}

export function isSelected(selection: Selection, id?: string) {
	return selection === 'all' || (typeof id === 'string' && selection.has(id));
}

/** Whether the selection lacks evidence. An absence then proves nothing. */
export function hasGap({ agents, gaps, main }: Trace, within: AgentSelector) {
	if (within === 'all') return gaps.length > 0;
	if (typeof within === 'object' && 'delegated' in within) {
		return gaps.some(gap => !('agentId' in gap) || gap.agentId !== main);
	}
	if (typeof within !== 'object' || !('agent' in within)) {
		const id = within === 'main' ? main : within.agentId;
		return gaps.some(gap =>
			'agentId' in gap ? gap.agentId === id : gap.kind === 'unknown-agent' && id !== main,
		);
	}
	return gaps.some(gap => {
		if (!('agentId' in gap)) return true;

		const agent = agents.get(gap.agentId);
		return typeof agent?.name === 'undefined' || agent.name === within.agent;
	});
}

/** The score of a check that lacks its evidence. */
export function missing({ gaps }: Trace) {
	return {
		score: 0,
		rationale:
			gaps.length > 0
				? gaps.map(gap => describeGap(gap)).join(' ')
				: 'No matching agent was observed.',
	};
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
