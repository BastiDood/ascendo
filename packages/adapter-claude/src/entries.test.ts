import { expect, test } from 'vitest';

import { decode } from './entries.ts';

test('keeps an unfamiliar SDK entry available to native Graders', () => {
	expect.assertions(1);

	const value = { type: 'new_event', extra: { number: 7 } };
	expect(decode({ value })).toStrictEqual({ kind: 'unknown', value });
});
