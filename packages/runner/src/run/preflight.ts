import { AscendoError } from '@ascendo/core';

import type { TurnStart } from './chain.ts';
import { turnKey, type Turn } from './discover/index.ts';

interface FailedJob extends Pick<TurnStart['job'], 'condition'> {
	readonly turn: Pick<Turn, 'id' | 'conversation'>;
}

interface Blocked {
	readonly kind: 'blocked';
	readonly recording: { readonly job: FailedJob };
}

/** Stop every Harness before its first Wave. Preserve an earlier cancellation reason. */
export async function checkStart(
	chosen: Promise<{ readonly start: { readonly kind: 'world' | 'turn' } | Blocked }>,
	{
		harness,
		signal,
		failure,
	}: {
		readonly harness: string;
		readonly signal: AbortSignal;
		readonly failure: AbortController;
	},
) {
	try {
		const { start } = await chosen;
		if (start.kind !== 'blocked') return;

		const { turn, condition } = start.recording.job;
		stop(
			new AscendoError(
				`Turn \`${turnKey(turn)}\` failed its assertions in the \`${condition}\` Condition.`,
			),
		);
	} catch (error) {
		stop(error);
	}

	function stop(cause: unknown) {
		if (!signal.aborted) {
			failure.abort(
				new AscendoError(
					`Stopped before running Cases. A Recording failed on \`${harness}\`.`,
					{ cause },
				),
			);
		}
	}
}
