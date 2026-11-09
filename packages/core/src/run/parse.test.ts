import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { ToolModule } from './parse.ts';

describe('tool metadata', () => {
	test('rejects a misspelled annotation instead of stripping it', () => {
		expect.assertions(1);

		const { error } = parseTool({ annotations: { readonlyHint: true } });

		expect(error?.issues).toMatchObject([
			{ code: 'unrecognized_keys', keys: ['readonlyHint'], path: ['default', 'annotations'] },
		]);
	});
});

function parseTool(metadata: JsonObject) {
	const tool = {
		description: 'Fetch one issue.',
		input: z.object({}),
		handler: () => '',
		...metadata,
	};
	return ToolModule.safeParse({ default: tool });
}
