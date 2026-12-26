import { AscendoError, formatError } from '@ascendo/core';
import type { RateLimit } from '@ascendo/core/harness';
import type { Stop } from '@ascendo/reporter';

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
	return reason instanceof RateLimitedError
		? { reason: 'rate_limit', ...reason.limit }
		: { reason: 'error', message: formatError(reason) };
}
