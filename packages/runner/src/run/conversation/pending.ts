import type { WantedRun } from '#attempts/index.ts';
import type { StoredReply } from '#store/index.ts';

import type { PendingAttempt, StoredAttempt } from './attempt.ts';

/** The Attempts that still lack the record of a wanted Run. */
export function pendingAttempts(
	wanted: Iterable<WantedRun<StoredReply>>,
	isRecorded: (index: number, attempt: StoredAttempt) => boolean,
) {
	const stored = new Map<StoredAttempt, PendingAttempt>();
	const fresh: PendingAttempt[] = [];
	for (const { index, number, attempt, fresh: place } of wanted) {
		if (typeof attempt === 'undefined') {
			fresh[place] ??= { cases: new Map<number, number>() };
			fresh[place].cases.set(index, number);
		} else if (!isRecorded(index, attempt)) {
			const { cases } = stored.getOrInsertComputed(attempt, () => ({
				stored: attempt,
				cases: new Map<number, number>(),
			}));
			cases.set(index, number);
		}
	}
	return [...stored.values(), ...fresh];
}
