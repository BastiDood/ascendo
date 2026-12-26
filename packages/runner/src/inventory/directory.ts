import { stat } from 'node:fs/promises';

import { AscendoError } from '@ascendo/core';

export class SuiteDirectoryError extends AscendoError {
	override readonly name = 'SuiteDirectoryError';
	readonly suite: string;

	constructor(suite: string, options?: ErrorOptions) {
		super(`\`${suite}\` is not a directory.`, options);
		this.suite = suite;
	}
}

/** A wrong suite path must fail instead of looking like a suite without servers or cases. */
export async function assertSuiteDirectory(suite: string) {
	try {
		const entry = await stat(suite);
		if (entry.isDirectory()) return;
	} catch (error) {
		throw new SuiteDirectoryError(suite, { cause: error });
	}

	throw new SuiteDirectoryError(suite);
}
