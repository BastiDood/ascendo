import { caseChainKey, turnChainKey, worldStart } from '#run/chain.ts';
import type { Case } from '#run/discover/index.ts';
import type { Chain } from '#run/plan/index.ts';
import { reusableSessions, type StoredChain } from '#run/reuse.ts';
import type { StoredEntry } from '#run/store.ts';
import { Recordings, storedRuns, type Keying } from '#run/turns/starts.ts';
import { FIRST_WAVE } from '#run/wave.ts';

/** A harness with the chains that `asc run full` of the selected cases would open. */
export interface Inspected extends Keying {
	readonly chains: readonly Chain<Case>[];
}

/**
 * The cases that need a new session. A case that continues a turn needs none when some recording
 * already has all of its sessions. A second wave depends on scores. The listing cannot predict it.
 */
export async function pendingCases(inspected: Inspected) {
	const recordings = new Recordings(inspected);
	const pending: string[] = [];
	await Promise.all(
		inspected.chains.map(async chain => {
			const { case: evalCase, turn } = chain;
			const stored =
				typeof turn === 'undefined'
					? [
							await storedRuns(
								inspected,
								chain,
								worldStart(inspected.starts, evalCase, evalCase.world),
							),
						]
					: await recordings.below(chain, turn);
			if (!stored.some(({ runs }) => runs >= FIRST_WAVE)) pending.push(evalCase.id);
		}),
	);
	return pending;
}

/** The IDs of the sessions to keep by the key of each chain in use. */
export type KeptSessions = ReadonlyMap<string, ReadonlySet<string>>;

export type SessionScope = 'unused' | 'superseded';

/** What `asc clean` keeps of the cache. */
export async function keptSessions(inspected: Inspected, scope: SessionScope) {
	const { digests, chains, store, starts } = inspected;
	const kept = new Map<string, ReadonlySet<string>>();
	const recordings = new Recordings(
		inspected,
		async (job, origin) => await keep(turnChainKey(inspected, job, origin)),
	);
	await Promise.all(
		chains.map(async chain => {
			const { case: evalCase, turn } = chain;
			const origins =
				typeof turn === 'undefined'
					? [worldStart(starts, evalCase, evalCase.world)]
					: await recordings.of(turn);
			await Promise.all(
				origins.map(async start => await keep(caseChainKey(inspected, chain, start))),
			);
		}),
	);
	return kept satisfies KeptSessions;

	async function keep(key: string) {
		const entries = selected(await store.load(key));
		kept.set(key, new Set(entries.values().map(({ id }) => id)));
		return entries;
	}

	function selected(chain: StoredChain<StoredEntry>) {
		switch (scope) {
			case 'unused':
				return chain.sessions;
			case 'superseded':
				return reusableSessions(chain, digests);
		}
	}
}
