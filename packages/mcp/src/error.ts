import { AscendoError, formatError } from '@ascendo/core';

/** The SDK only sends the outer message of a thrown Tool error. */
export async function toolResult<T>(operation: Promise<T>) {
	try {
		return await operation;
	} catch (error) {
		throw error instanceof AscendoError && typeof error.cause !== 'undefined'
			? new Error(formatError(error), { cause: error })
			: error;
	}
}
