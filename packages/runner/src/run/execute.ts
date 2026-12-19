import { addAbortListener } from 'node:events';

import { commandOutcome } from '@ascendo/reporter';

import { htmlDirectory } from '#artifacts.ts';

import type {
	EvaluationOptions,
	HarnessReport,
	InvocationEvent,
	RunOptions,
	RunResult,
} from './contract.ts';
import { shareCheckout } from './lock/index.ts';

/** Both policies hold the checkout through evaluation and presentation. */
export function bindRun(
	evaluateSuite: (
		input: EvaluationOptions,
		onEvent?: RunOptions['onEvent'],
	) => Promise<readonly HarnessReport[]>,
) {
	return async function runSuite({ present, onEvent, signal, ...options }: RunOptions) {
		const startedAt = Temporal.Now.instant().toString();
		using scope = new DisposableStack();
		scope.use(await shareCheckout(options.root, signal));

		// Forward interruption without transferring the caller's signal or its reason.
		const controller = new AbortController();
		scope.use(addAbortListener(signal, () => controller.abort()));
		let failure: { readonly error: unknown } | undefined;
		const reports = await evaluateSuite(
			{ ...options, startedAt, signal: controller.signal },
			typeof onEvent === 'undefined' ? onEvent : forward,
		);
		if (typeof failure !== 'undefined') throw failure.error;

		const outcome = commandOutcome(reports);
		await present?.(reports, htmlDirectory(options.root));
		const result: RunResult = { reports, outcome };
		return result;

		function forward(event: InvocationEvent) {
			if (typeof failure !== 'undefined') return;
			try {
				onEvent?.(event);
			} catch (error) {
				// Let active Sessions drain before propagating the observer's error.
				failure = { error };
				controller.abort();
			}
		}
	};
}
