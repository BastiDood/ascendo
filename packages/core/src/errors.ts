import { inspect } from 'node:util';

import { z } from 'zod';

/** An error that a suite author can fix; any other error is a bug in Ascendo itself. */
export class AscendoError extends Error {
	override readonly name: string = 'AscendoError';
}

/** The message of each `AscendoError` in the chain, then the details of the first other cause. */
export function formatError(error: unknown): string {
	if (error instanceof AscendoError) {
		const { message, cause } = error;
		return typeof cause === 'undefined'
			? message
			: `${message}\nCaused by: ${formatError(cause)}`;
	}
	if (error instanceof z.ZodError) return z.prettifyError(error);
	// An operating system error describes the environment, and its stack only points into Node.
	if (Error.isError(error) && 'syscall' in error) return error.message;
	return inspect(error);
}
