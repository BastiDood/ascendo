import { AscendoError } from '@ascendo/core';
import { expect, test } from 'vitest';

import { defaultReport } from './select.ts';

const OLD = '0123456789abcdef0123456789abcdef';
const NEW = 'fedcba9876543210fedcba9876543210';

test('prefers the current Pin over a newer report', () => {
	expect.assertions(1);
	expect(defaultReport('claude', [NEW, OLD], OLD)).toStrictEqual({ id: OLD });
});

test('falls back to the newest report and names a cleaned-up Pin', () => {
	expect.assertions(2);
	expect(defaultReport('claude', [NEW, OLD])).toStrictEqual({ id: NEW });
	expect(defaultReport('claude', [NEW], OLD)).toStrictEqual({ id: NEW, missingPin: OLD });
});

test('rejects a Harness without local reports', () => {
	expect.assertions(1);
	expect(() => defaultReport('claude', [], OLD)).toThrow(AscendoError);
});
