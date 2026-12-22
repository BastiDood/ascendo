import type { AgentInfo, Trace } from '@ascendo/core';
import type { Writable } from 'type-fest';

import { JUDGE_RENDERING, type EvidenceIndex, type SessionEvidence } from '#run/grade/evidence.ts';

type IndexedTrace = Pick<Trace, 'session' | 'main' | 'transcript' | 'agents' | 'gaps'>;

/** The index of the Judge. The transcript has a file of its own. */
export function indexSession(
	{ session, main, transcript, agents: known, gaps }: IndexedTrace,
	databases: EvidenceIndex['databases'],
) {
	const agents: AgentInfo[] = [];
	for (const { transcript: _, ...agent } of known.values()) agents.push(agent);

	const truncated: number[] = [];
	for (const step of transcript) {
		if (step.type === 'tool' && step.truncated === true) truncated.push(step.order.start);
	}

	const current: Writable<SessionEvidence> = { session, agents, gaps, truncated };
	if (typeof main === 'string') current.main = main;
	return {
		version: JUDGE_RENDERING,
		current,
		ancestors: { available: false, reason: 'Only the current Run is included.' },
		databases,
	} satisfies EvidenceIndex;
}
