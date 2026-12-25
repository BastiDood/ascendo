import { turnsBefore, type Start, type TurnStart } from '#run/chain.ts';

/** A failed assertion of a turn blocks every case that continues it. */
export interface BlockedStart {
	readonly kind: 'blocked';
	/** The recording that failed its check. */
	readonly recording: TurnStart;
}

export interface ReachedStart {
	/** The start of the runs that count. It is absent when the chain has none. */
	readonly opened?: Start | undefined;
	/** The last start that the chain chose. It is absent when a stop prevented the choice. */
	readonly chosen?: Start | BlockedStart;
}

/**
 * Each recording that the chains reached with every one before it. Each appears once, however many
 * chains continue it. A stop can keep a chain from its last choice. Its runs then still belong to the
 * recording below which they ran.
 */
export function reachedRecordings(starts: Iterable<ReachedStart>) {
	const reached = new Map<string, TurnStart>();
	for (const { opened, chosen } of starts) {
		const last = chosen?.kind === 'blocked' ? chosen.recording : chosen;
		const start = opened ?? last;
		if (typeof start === 'undefined') continue;
		for (const recording of turnsBefore(start)) reached.set(recording.entry.id, recording);
	}
	return reached.values();
}
