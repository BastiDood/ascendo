import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { AscendoError, formatError } from './errors.ts';

describe('error formatting', () => {
	test('lists each AscendoError in the chain and renders a Zod cause readably', () => {
		expect.assertions(1);

		const cause = new z.ZodError([
			{ code: 'custom', message: 'Expected an integer.', path: ['votes'], input: 'two' },
		]);
		const inner = new AscendoError('evals/+config.ts is invalid.', { cause });
		const outer = new AscendoError('Discovery failed.', { cause: inner });

		expect(formatError(outer)).toBe(
			[
				'Discovery failed.',
				'Caused by: evals/+config.ts is invalid.',
				'Caused by: ✖ Expected an integer.\n  → at votes',
			].join('\n'),
		);
	});
});
