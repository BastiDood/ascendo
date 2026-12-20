import { AscendoError } from '@ascendo/core';
import { expect, test } from 'vitest';

import { toolResult } from './error.ts';

test('keeps the underlying diagnostic in the message visible to the Tool caller', async () => {
	expect.assertions(1);

	const cause = new AscendoError('Access denied.');
	const error = new AscendoError('Cannot read the Suite.', { cause });
	await expect(toolResult(Promise.reject(error))).rejects.toMatchObject({
		message: 'Cannot read the Suite.\nCaused by: Access denied.',
		cause: error,
	});
});

test('does not expose internal causes of unexpected errors', async () => {
	expect.assertions(1);

	const error = new TypeError('Unexpected input.', { cause: new Error('Internal details.') });
	await expect(toolResult(Promise.reject(error))).rejects.toBe(error);
});
