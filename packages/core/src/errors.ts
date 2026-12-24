import { inspect } from 'node:util';

import { z } from 'zod';

/** An error that a suite author can fix; any other error is a bug in Ascendo itself. */
export class AscendoError extends Error {
	override readonly name: string = 'AscendoError';
}

/** The message of each `AscendoError` in the chain, then the details of the first other cause. An `AggregateError` lists each of its errors. */
export function formatError(error: unknown): string {
	if (error instanceof AscendoError) {
		const { message, cause } = error;
		return typeof cause === 'undefined'
			? message
			: `${message}\nCaused by: ${formatError(cause)}`;
	}
	if (error instanceof AggregateError) {
		const { message, errors }: { message: string; errors: readonly unknown[] } = error;
		const items = errors.map(item => `- ${formatError(item).replaceAll('\n', '\n  ')}`);
		if (message !== '') items.unshift(message);
		return items.join('\n');
	}
	if (error instanceof z.ZodError) return z.prettifyError(error);
	// An operating system error describes the environment. Its stack only points into Node.
	return Error.isError(error) && 'syscall' in error ? error.message : inspect(error);
}
