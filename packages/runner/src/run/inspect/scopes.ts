import type { SuiteSource } from '#run/prepare.ts';

/** What `asc clean` can delete, from what costs nothing to what costs the most to get back. */
export const CLEANUPS = ['logs', 'unused', 'superseded', 'transcripts'] as const;
export type Cleanup = (typeof CLEANUPS)[number];

interface LocalCleaning extends Pick<SuiteSource, 'root'> {
	/** `logs` deletes the output that is cheap to rebuild. `transcripts` keeps only the results. */
	readonly kind: 'logs' | 'transcripts';
}

interface SessionCleaning extends SuiteSource {
	/**
	 * `unused` deletes the sessions that the current suite cannot reach. `superseded` also deletes
	 * those that the next run would not reuse.
	 */
	readonly kind: 'unused' | 'superseded';
}

export type CleanOptions = LocalCleaning | SessionCleaning;

export interface CleanResult {
	/** The sessions that are gone. It is zero when only a part of each one is. */
	readonly sessions: number;
	readonly bytes: number;
}

/** What each cleanup would free. */
export type Measured = Readonly<Record<Cleanup, CleanResult>>;
