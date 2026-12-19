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

export type { Stop } from '@ascendo/reporter';

/**
 * `signal` is the caller's interrupt. `stop` aborts with the first failure or with a
 * `RateLimitedError`. Every session of the invocation observes it.
 */
export function stopOf(interrupted: boolean, { aborted, reason }: AbortSignal): Stop | undefined {
	// An interrupt that follows a stop only ends the sessions that the stop already ends.
	if (aborted) {
		return reason instanceof RateLimitedError
			? { reason: 'rate_limit', ...reason.limit }
			: { reason: 'error', message: formatError(reason) };
	}
	if (interrupted) return { reason: 'interrupt' };
}
