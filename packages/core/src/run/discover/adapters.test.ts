import { describe, expect, test } from 'vitest';

import { checkAdapters, MissingAdapterError } from './adapters.ts';
import type { ConfigExport } from './parse.ts';

describe(checkAdapters, () => {
	test('needs a database adapter only for a server with +schema.ts', () => {
		expect.assertions(2);

		expect(() => checkAdapters(config(), [{ id: 'tracker', stateful: true }])).toThrow(
			MissingAdapterError,
		);
		expect(() => checkAdapters(config(), [{ id: 'tracker', stateful: false }])).not.toThrow();
	});
});

function config() {
	return {
		harness: {
			id: 'stub',
			runtime: 'stub',
			settings: { model: 'haiku' },
			overrides: {
				'~standard': { version: 1, vendor: 'stub', validate: () => ({ value: {} }) },
			},
			version: async () => await Promise.resolve('1.0.0'),
			scope: () => ({ excerpts: [], executes: false, roots: [] }),
			start() {
				throw new TypeError('No session starts in this test.');
			},
		},
		concurrency: 1,
		votes: 5,
		maxRuns: 10,
		dangerouslyDeclaredReads: {},
	} satisfies ConfigExport;
}
