import { describe, expect, test } from 'vitest';

import { checkAdapters, MissingAdapterError } from './adapters.ts';

describe(checkAdapters, () => {
	test('needs a database adapter only for a server with +schema.ts', () => {
		expect.assertions(2);

		expect(() => checkAdapters([{ id: 'tracker', stateful: true }])).toThrow(
			MissingAdapterError,
		);
		expect(() => checkAdapters([{ id: 'tracker', stateful: false }])).not.toThrow();
	});
});
