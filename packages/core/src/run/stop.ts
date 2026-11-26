import type { SDKRateLimitInfo } from '@anthropic-ai/claude-agent-sdk';
import type { Writable } from 'type-fest';

import { AscendoError, formatError } from '#errors.ts';

export class RateLimitedError extends AscendoError {
	override readonly name = 'RateLimitedError';
	readonly info: SDKRateLimitInfo;

	constructor(info: SDKRateLimitInfo) {
		const limit =
			typeof info.rateLimitType === 'undefined'
				? 'The usage limit'
				: `The ${info.rateLimitType} usage limit`;
		super(`${limit} rejected a session.`);
		this.info = info;
	}
}

export interface UserInterrupt {
	readonly reason: 'interrupt';
}

export interface RateLimitStop {
	readonly reason: 'rate_limit';
	readonly limit?: string;
	/** An ISO instant. */
	readonly resetsAt?: string;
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
	{ aborted: interrupted }: AbortSignal,
	{ aborted: stopped, reason }: AbortSignal,
): Stop | undefined {
	// An interrupt that follows a stop only ends the sessions that the stop already ends.
	if (stopped) {
		return reason instanceof RateLimitedError
			? rateLimitStop(reason.info)
			: { reason: 'error', message: formatError(reason) };
	}
	if (interrupted) return { reason: 'interrupt' };
}

function rateLimitStop({ rateLimitType, resetsAt }: SDKRateLimitInfo) {
	const stop: Writable<RateLimitStop> = { reason: 'rate_limit' };
	if (typeof rateLimitType !== 'undefined') stop.limit = rateLimitType;
	// The SDK reports seconds since the epoch.
	if (typeof resetsAt !== 'undefined') {
		stop.resetsAt = Temporal.Instant.fromEpochMilliseconds(resetsAt * 1000).toString();
	}

	return stop;
}
