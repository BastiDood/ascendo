import { AscendoError } from '@ascendo/core';

import type { RecordingStatus } from './recording/index.ts';

/** Stop every Harness before its first Wave. Preserve an earlier cancellation reason. */
export async function checkStart(
	start: Promise<RecordingStatus>,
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
	let result: RecordingStatus;
	try {
		result = await start;
	} catch (error) {
		stop(error);
		return;
	}
	if (result.status === 'valid') return;

	const { turn, condition } = result.assertion;
	stop(
		new AscendoError(
			`Turn \`${turn}\` failed its assertions in the \`${condition}\` Condition.`,
		),
	);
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
