import { createHash } from 'node:crypto';

import type { Thread, Trace } from '@ascendo/core';
import type { Writable } from 'type-fest';

import {
	CALLS,
	EVENTS,
	JUDGE_RENDERING,
	type EvidenceIndex,
	type IndexedThread,
	type SessionEvidence,
} from '#run/grade/evidence.ts';

type EvidenceTrace = Pick<Trace, 'main' | 'threads' | 'toolUses' | 'dispatches' | 'gaps'>;

export type SessionProjection = ReturnType<typeof projectSession>;

/** The trace already resolved ambiguous Tool IDs and ordered the dispatches. */
export function projectSession(
	{ main, threads: known, toolUses, dispatches, gaps }: EvidenceTrace,
	events: string,
	databases: EvidenceIndex['databases'],
) {
	const links = new Map<string, number[]>();
	for (const { request, dispatches } of toolUses.values()) {
		if (typeof request.threadId === 'undefined') continue;
		for (const call of dispatches) {
			if (typeof call.threadId === 'undefined') {
				links.getOrInsert(request.threadId, []).push(call.dispatch);
			}
		}
	}

	const all = new Map<string, Thread>(known);

	if (typeof main === 'string') all.getOrInsert(main, { id: main });

	const threads = all
		.values()
		.map(thread => indexedThread(thread, links.get(thread.id)))
		.toArray();

	const current: Writable<SessionEvidence> = { threads, gaps, events: EVENTS, calls: CALLS };
	if (typeof main === 'string') current.main = main;

	const index: EvidenceIndex = {
		version: JUDGE_RENDERING,
		current,
		ancestors: { available: false, reason: 'Only the current Run is included.' },
		databases,
	};
	const text = JSON.stringify(index);
	const calls = dispatches.map(call => `${JSON.stringify(call)}\n`).join('');
	const digest = createHash('sha256').update(text).update(events).update(calls).digest('hex');
	return { text, calls, digest };
}

function indexedThread(thread: Thread, dispatches?: readonly number[]) {
	const row: Writable<IndexedThread> = { ...thread };
	if (typeof dispatches !== 'undefined') row.dispatches = dispatches;
	return row;
}
