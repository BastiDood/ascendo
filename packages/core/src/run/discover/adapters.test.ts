import { describe, expect, test } from 'vitest';

import { checkAdapters, MissingAdapterError } from './adapters.ts';
import type { ConfigExport } from './parse.ts';

const MODELS = { run: { model: 'haiku' } };

const tracker = { id: 'tracker', stateful: false };

describe(checkAdapters, () => {
	test('needs a database adapter for a server with +schema.ts', () => {
		expect.assertions(1);

		expect(() => checkAdapters(processConfig(), [{ id: 'tracker', stateful: true }])).toThrow(
			MissingAdapterError,
		);
	});

	test('needs an MCP host only for an endpoint harness with servers', () => {
		expect.assertions(3);

		expect(() => checkAdapters(endpointConfig(), [tracker])).toThrow(MissingAdapterError);
		expect(() => checkAdapters(endpointConfig(), [])).not.toThrow();
		expect(() => checkAdapters(processConfig(), [tracker])).not.toThrow();
	});
});

function processConfig() {
	return {
		harness: {
			reach: 'process',
			version: async () => await Promise.resolve('1.0.0'),
			start() {
				throw new TypeError('No session starts in this test.');
			},
		},
		models: MODELS,
		concurrency: 1,
	} satisfies ConfigExport;
}

function endpointConfig() {
	return {
		harness: {
			reach: 'endpoint',
			version: async () => await Promise.resolve('1.0.0'),
			start() {
				throw new TypeError('No session starts in this test.');
			},
		},
		models: MODELS,
		concurrency: 1,
	} satisfies ConfigExport;
}
