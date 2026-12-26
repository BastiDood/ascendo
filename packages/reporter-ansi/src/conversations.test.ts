import { MESSAGE_MARKS } from '@ascendo/reporter';
import { expect, test } from 'vitest';

import { wentOn } from './conversations.ts';

test('counts the Attempts that went on out of those that sent the message', () => {
	expect.assertions(2);
	// `answered` and `passed` went on. `failed` and `errored` only sent it.
	expect(wentOn(MESSAGE_MARKS)).toBe('2/4');
	expect(wentOn(['unsent', 'interrupted'])).toBe('-');
});
