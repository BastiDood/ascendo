import { settleAll } from '@ascendo/adapter/settle';

import { schedule, scheduledCases } from '#schedule/index.ts';
import type { ReadRun } from '#score/index.ts';
import { Store } from '#store/index.ts';
import type { Case } from '#suite/discover/index.ts';
import type { PreparedHarness } from '#suite/index.ts';

import { StoredConversation } from './stored.ts';

interface Listing {
	readonly root: string;
	readonly cases: readonly Case[];
	/** The most Attempts of `asc run lite`. */
	readonly limit: number;
}

/**
 * The IDs of the cases that need a new session on one harness. It follows the schedule of `asc run lite`
 * over the Store alone. The first Attempt that the Store cannot finish ends the schedule. The scores of a
 * new session could change what comes after it.
 */
export async function pendingCases(
	{ root, cases, limit }: Listing,
	{ harness, graders, conversations }: PreparedHarness,
) {
	const store = new Store(root, harness.id);
	const version = await harness.version();
	const stored = await settleAll(
		conversations.map(
			async planned => await StoredConversation.read(planned, { store, graders, version }),
		),
	);

	const pending = new Set<string>();
	await schedule<ReadRun>({
		cases: scheduledCases(cases),
		limit,
		async bring(demand) {
			const runs: ReadRun[] = [];
			await settleAll(
				stored.map(async conversation => {
					const { condition } = conversation.planned;
					for (const listed of await conversation.runs(demand[condition])) {
						switch (listed.lacks) {
							case 'nothing':
								runs.push(listed.run);
								break;
							case 'session':
								pending.add(listed.run.case);
								runs.push({ ...listed.run, status: 'interrupted' });
								break;
							// `asc run` only grades the reply. The new score can still ask for more Attempts.
							case 'score':
								runs.push({ ...listed.run, status: 'interrupted' });
								break;
						}
					}
				}),
			);
			return runs;
		},
	});
	return pending.values().toArray();
}
