import { settleAll } from '@ascendo/adapter/settle';

import { schedule, scheduledCases } from '#schedule/index.ts';
import type { AttemptLimits } from '#schedule/limits.ts';
import type { ReadRun } from '#score/index.ts';
import { Store } from '#store/index.ts';
import type { Case } from '#suite/discover/index.ts';
import type { PreparedHarness } from '#suite/index.ts';

import { StoredConversation } from './stored.ts';

interface Listing {
	readonly root: string;
	readonly cases: readonly Case[];
	readonly limits: AttemptLimits;
}

/**
 * The IDs of the cases that need a new session on one harness. It follows the schedule of `asc run lite`
 * over the Store alone. An Attempt that the Store cannot finish ends the schedule of its Role. The scores
 * of a new session could change what comes after it.
 */
export async function pendingCases(
	{ root, cases, limits }: Listing,
	{
		harness,
		graders,
		conversations,
	}: Pick<PreparedHarness, 'harness' | 'graders' | 'conversations'>,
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
		limits,
		conversations: stored.map(conversation => {
			const { condition, messages } = conversation.planned;
			return {
				condition,
				cases: messages.map(({ case: { id } }) => id),
				async run(demand) {
					const runs: ReadRun[] = [];
					for (const { lacks, run } of await conversation.runs(demand)) {
						switch (lacks) {
							case 'nothing':
								runs.push(run);
								break;
							case 'session':
								pending.add(run.case);
								runs.push({ ...run, status: 'interrupted', reason: 'stopped' });
								break;
							// `asc run` only grades the reply. The new score can still ask for more Attempts.
							case 'score':
								runs.push({ ...run, status: 'interrupted', reason: 'stopped' });
								break;
						}
					}
					return runs;
				},
			};
		}),
	});
	return pending.values().toArray();
}
