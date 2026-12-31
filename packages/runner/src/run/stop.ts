import { AscendoError, formatError } from '@ascendo/core';
import type { RateLimit } from '@ascendo/core/harness';
import type { GraderFailure, Stop } from '@ascendo/reporter';

import { GraderError } from './conversation/grade/errors.ts';

export class RateLimitedError extends AscendoError {
	override readonly name = 'RateLimitedError';
	readonly limit: RateLimit;

	constructor(limit: RateLimit) {
		const subject =
			typeof limit.limit === 'undefined'
				? 'The usage limit'
				: `The ${limit.limit} usage limit`;
		super(`${subject} rejected a session.`);
		this.limit = limit;
	}
}

export type { Stop };

/**
 * Why a harness stopped. `signal` aborts with the first of these: the interrupt of the caller, a
 * failure, or a `RateLimitedError`. Whatever follows only ends sessions that the stop already ends.
 */
export function stopOf({ aborted, reason }: AbortSignal, interrupt: AbortSignal): Stop | undefined {
	if (!aborted) return;
	if (interrupt.aborted && reason === interrupt.reason) return { reason: 'interrupt' };
	if (reason instanceof RateLimitedError) return { reason: 'rate_limit', ...reason.limit };

	const failures: readonly unknown[] =
		reason instanceof AggregateError ? reason.errors : [reason];
	let cause: unknown = reason;
	const graderErrors: GraderFailure[] = [];
	for (const error of failures) {
		if (!(error instanceof GraderError)) continue;
		if (failures.length === 1) cause = error;
		graderErrors.push(error.diagnostic());
	}

	const message = formatError(cause);
	return graderErrors.length === 0
		? { reason: 'error', message }
		: { reason: 'error', message, graderErrors };
}
