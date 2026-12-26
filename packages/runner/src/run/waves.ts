import { settleAll } from '@ascendo/adapter/settle';
import { ROLES, type Role } from '@ascendo/reporter';

import { plannedRuns, sizedCasesOf, waveStopOf } from '#score/index.ts';
import { FIRST_WAVE } from '#score/wave.ts';

import type { Conversation, ProgressEvents, WaveBudget } from './conversation/index.ts';

/** What the waves of one harness run with. */
export interface Waves extends ProgressEvents {
	readonly conversations: readonly Conversation[];
	/** The most runs of each case in each condition that the waves of a role plan. */
	readonly maxRuns: number;
	readonly signal: AbortSignal;
	/** Stops every harness. */
	readonly fail: (error: unknown) => void;
}

/** The roles of a harness run their waves side by side on the shared scheduler. */
export async function runRoles(waves: Waves) {
	const { conversations, signal } = waves;
	return await settleAll(
		ROLES.reduce<Promise<RoleRuns>[]>((started, role) => {
			const own = conversations.filter(({ planned }) => planned.case.role === role);
			if (own.length > 0 && !signal.aborted) {
				started.push(runWaves({ ...waves, conversations: own }, role));
			}
			return started;
		}, []),
	);
}

type RoleRuns = Awaited<ReturnType<typeof runWaves>>;

/**
 * Runs the waves of one role in two stages. Each wave gives every case of the role the same number
 * of new runs. After the first wave, the planner sizes at most one more wave from its counted
 * runs, once, up to `maxRuns`. `lite` caps `maxRuns` at the first wave. It thus plans no second
 * wave. A stopped harness runs no further wave.
 */
async function runWaves(waves: Waves, role: Role) {
	const { conversations, maxRuns } = waves;
	const ids = new Set(conversations.values().map(({ planned }) => planned.case.id));

	const first = await runWave(waves, { runs: FIRST_WAVE, before: 0 });
	if (first.stopped) return { role, records: first.records };

	const planned = plannedRuns(sizedCasesOf(ids, first.records), { runs: FIRST_WAVE, maxRuns });
	const runs = Math.max(planned, storedRuns(waves));
	const { records, stopped } =
		runs > FIRST_WAVE ? await runWave(waves, { runs, before: FIRST_WAVE }) : first;
	if (stopped) return { role, records };

	const sized = sizedCasesOf(ids, records);
	return { role, records, waves: waveStopOf(sized, { runs, maxRuns }) };
}

/**
 * The runs that every conversation of the role already has. An edit of a grader can change the planned
 * runs. The role never counts fewer runs than an earlier invocation paid for.
 */
function storedRuns({ conversations, maxRuns }: Waves) {
	let runs = maxRuns;
	for (const { opened } of conversations) {
		if (typeof opened === 'undefined') return 0;
		runs = Math.min(runs, opened.held);
	}
	return runs;
}

/** Brings every conversation of the role to the runs of the wave, side by side. */
async function runWave(
	{ conversations, signal, fail, onPlanned, onFinished }: Waves,
	{ runs, before }: WaveBudget,
) {
	onPlanned(conversations.length * (runs - before));
	const results = await settleAll(
		conversations.map(
			async conversation =>
				await conversation.run({ runs, before, fail, onPlanned, onFinished }),
		),
	);
	return { records: results.flat(), stopped: signal.aborted };
}
