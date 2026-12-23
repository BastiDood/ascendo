import type { Writable } from 'type-fest';

import { JUDGE_RENDERING, type EvidenceIndex, type SessionEvidence } from '#run/grade/evidence.ts';
import type { TraceInput } from '#run/trace/index.ts';

/** The index of the Judge. The transcript has a file of its own. */
export function indexSession(
	{ session, main, transcript, agents, gaps }: TraceInput,
	databases: EvidenceIndex['databases'],
) {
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
