import { addAbortListener } from 'node:events';

import { commandOutcome } from '@ascendo/reporter';

import { htmlDirectory } from '#artifacts.ts';

import type { EvaluationOptions, HarnessReport } from './index.ts';
import { shareCheckout } from './lock/index.ts';

export interface RunOptions extends Omit<EvaluationOptions, 'startedAt'> {
	/** Finish derived output before clean can delete the reports. */
	readonly present?: (reports: readonly HarnessReport[], html: string) => Promise<void>;
}
export interface RunResult {
	readonly reports: readonly HarnessReport[];
	readonly outcome: ReturnType<typeof commandOutcome>;
}

/** Hold the checkout until every writer and the presentation have settled. */
export async function execute(
	{ present, onEvent, signal, ...options }: RunOptions,
	evaluate: (input: EvaluationOptions) => Promise<HarnessReport[]>,
) {
	const startedAt = Temporal.Now.instant().toString({ smallestUnit: 'second' });
	using scope = new DisposableStack();
	scope.use(await shareCheckout(options.root, signal));
	const controller = new AbortController();
	scope.use(addAbortListener(signal, () => controller.abort()));
	let failure: { readonly error: unknown } | undefined;
	const reports = await evaluate({
		...options,
		startedAt,
		signal: controller.signal,
		onEvent:
			typeof onEvent === 'undefined'
				? onEvent
				: event => {
						if (typeof failure !== 'undefined') return;
						try {
							onEvent(event);
						} catch (error) {
							failure = { error };
							controller.abort();
						}
					},
	});
	if (typeof failure !== 'undefined') throw failure.error;

	const outcome = commandOutcome(reports);
	await present?.(reports, htmlDirectory(options.root));
	const result: RunResult = { reports, outcome };
	return result;
}
