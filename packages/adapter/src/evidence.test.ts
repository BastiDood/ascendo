import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { openUnion } from './evidence.ts';

describe(openUnion, () => {
	const Part = openUnion(
		z.discriminatedUnion('type', [
			z.looseObject({ type: z.literal('text'), text: z.string() }),
			z.looseObject({ type: z.enum(['image', 'audio']), data: z.string() }),
		]),
	);

	test('keeps a value of a new type whole', () => {
		expect.assertions(2);

		const value = { type: 'video', text: 1 };
		expect(Part.parse(value)).toStrictEqual({ type: 'unknown', value });
		const named = { type: 'unknown' };
		expect(Part.parse(named)).toStrictEqual({ type: 'unknown', value: named });
	});

	test('rejects a listed type that does not parse and a value without a type', () => {
		expect.assertions(2);

		expect(() => Part.parse({ type: 'audio', data: 1 })).toThrow(z.ZodError);
		expect(() => Part.parse({ text: 'a' })).toThrow(z.ZodError);
	});
});
