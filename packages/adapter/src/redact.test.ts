import { expect, test } from 'vitest';
import { z } from 'zod';

import { redactValue } from './redact.ts';

test('redacts every string of a value, also inside a longer string and in a key', () => {
	expect.assertions(1);

	expect(
		redactValue({ text: 'key=sk-1 "sk-1"', list: [1, { 'sk-1': null }] }, z.unknown(), 'sk-1'),
	).toStrictEqual({
		text: 'key={{ascendo:credential}} "{{ascendo:credential}}"',
		list: [1, { '{{ascendo:credential}}': null }],
	});
});

test('keeps a value without the credential', () => {
	expect.assertions(1);

	const value = { text: 'nothing' };
	expect(redactValue(value, z.unknown(), 'sk-1')).toBe(value);
});
