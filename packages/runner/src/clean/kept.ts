import type { Memo } from '@ascendo/adapter/memo';
import { settleAll } from '@ascendo/adapter/settle';

import { reusableAttempts } from '#attempts/index.ts';
import { withDeclared, type StoredChain } from '#reuse/index.ts';
import type { StoredRecord } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

/** The exclusive checkout lock keeps the Store stable. One read of each chain thus serves every reader. */
export type ChainReader = Pick<Memo<string, Promise<StoredChain<StoredRecord>>>, 'get'>;

/** The IDs of the sessions to keep by the key of each chain in use. */
export type KeptSessions = ReadonlyMap<string, ReadonlySet<string>>;

export type SessionScope = 'unused' | 'superseded';

/** What `asc clean` keeps of the cache of one harness. */
export async function keptSessions(
	conversations: readonly PlannedConversation[],
	stored: ChainReader,
	scope: SessionScope,
) {
	const kept = new Map<string, ReadonlySet<string>>();
	await settleAll(
		conversations.map(async ({ messages, digests }) => {
			const read = await Promise.all(
				messages.map(async ({ key, path, declared }) => ({
					path,
					chain: withDeclared(await stored.get(key), declared, digests),
				})),
			);
			// A Session whose earlier message no longer counts belongs to no Attempt.
			const used =
				scope === 'unused'
					? read.values().flatMap(({ chain }) => chain.sessions)
					: reusableAttempts(read, digests)
							.values()
							.flatMap(attempt => attempt.values());
			const ids = new Set(used.map(({ id }) => id));
			// No other conversation has one of these Chains.
			for (const { key } of messages) kept.set(key, ids);
		}),
	);
	return kept satisfies KeptSessions;
}
