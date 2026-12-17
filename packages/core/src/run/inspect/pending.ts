import { FIRST_WAVE } from '#run/wave.ts';

/** A missing Recording leaves its descendant Chains without completed Attempts. */
export function needsSession(completed: ReadonlySet<number> | undefined, runs = FIRST_WAVE) {
	if (typeof completed === 'undefined') return true;
	for (let attempt = 1; attempt <= runs; ++attempt) {
		if (!completed.has(attempt)) return true;
	}
	return false;
}
