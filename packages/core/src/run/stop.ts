import { AscendoError, formatError } from '#errors.ts';

/** A usage limit that rejected a session, as the harness reports it. */
export interface RateLimit {
	readonly limit?: string;
	/** An ISO instant. */
	readonly resetsAt?: string;
}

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

export interface UserInterrupt {
	readonly reason: 'interrupt';
}

export interface RateLimitStop extends RateLimit {
	readonly reason: 'rate_limit';
}

export interface FailureStop {
	readonly reason: 'error';
	readonly message: string;
}

export type Stop = UserInterrupt | RateLimitStop | FailureStop;

/**
 * `signal` is the caller's interrupt. `stop` aborts with the first failure, or with a
 * `RateLimitedError`, and every session of the invocation observes it.
 */
export function stopOf(
	interrupted: boolean,
	{ aborted: stopped, reason }: AbortSignal,
): Stop | undefined {
	// An interrupt that follows a stop only ends the sessions that the stop already ends.
	if (stopped) {
		return reason instanceof RateLimitedError
			? { reason: 'rate_limit', ...reason.limit }
			: { reason: 'error', message: formatError(reason) };
	}
	if (interrupted) return { reason: 'interrupt' };
}
