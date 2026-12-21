import { createHash } from 'node:crypto';

import type { Thread, Trace } from '@ascendo/core';
import type { Writable } from 'type-fest';

import {
	CALLS,
	NATIVE,
	JUDGE_RENDERING,
	type EvidenceIndex,
	type IndexedThread,
	type NativeIndex,
} from '#run/grade/evidence.ts';

export interface Transcript {
	readonly history: { readonly id: string; readonly inherited?: number };
	readonly path: string;
	readonly digest: string;
}

type EvidenceTrace = Pick<Trace, 'main' | 'threads' | 'toolUses' | 'dispatches' | 'gaps'>;

export type SessionProjection = ReturnType<typeof projectSession>;

/** The trace already resolved ambiguous Tool IDs and ordered the dispatches. */
export function projectSession(
	{ main, threads, toolUses, dispatches, gaps }: EvidenceTrace,
	transcripts: readonly Transcript[],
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

	const remaining = new Map<string, Thread>(threads);
	if (typeof main === 'string' && !remaining.has(main)) remaining.set(main, { id: main });

	const rows: Writable<IndexedThread>[] = [];
	const copies = transcripts.map(({ history, path }, index) => {
		const target = `${NATIVE}/${index}.jsonl`;
		rows.push({
			...remaining.get(history.id),
			...history,
			transcript: { available: true, value: target },
		});
		remaining.delete(history.id);
		return { path, target };
	});

	for (const thread of remaining.values()) {
		rows.push({
			...thread,
			transcript: { available: false, reason: 'No transcript was captured for this thread.' },
		});
	}

	for (const row of rows) {
		const numbers = links.get(row.id);
		if (typeof numbers !== 'undefined') row.dispatches = numbers;
	}

	const native: Writable<NativeIndex> = { threads: rows, gaps };
	if (typeof main === 'string') native.main = main;

	const index: EvidenceIndex = {
		version: JUDGE_RENDERING,
		current: {
			native: { available: true, value: native },
			calls: { available: true, value: CALLS },
		},
		ancestors: { available: false, reason: 'Only the current Run is included.' },
		databases,
	};
	const text = JSON.stringify(index);
	const calls = dispatches.map(call => `${JSON.stringify(call)}\n`).join('');
	const digest = createHash('sha256').update(text);
	for (const { digest: content } of transcripts) digest.update(content);
	return { text, calls, copies, digest: digest.update(calls).digest('hex') };
}
