import { AscendoError } from '@ascendo/core';

import type { BlockedStart } from './turns/index.ts';

/** Stop every Harness before its first Wave. Preserve an earlier cancellation reason. */
export async function checkStart(
	chosen: Promise<{ readonly start: { readonly kind: 'world' | 'turn' } | BlockedStart }>,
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

		const { turn, condition } = start.assertion;
		stop(
			new AscendoError(
				`Turn \`${turn}\` failed its assertions in the \`${condition}\` Condition.`,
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
