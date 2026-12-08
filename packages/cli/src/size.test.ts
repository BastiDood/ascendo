import { describe, expect, test } from 'vitest';

import { sizeText } from './size.ts';

describe(sizeText, () => {
	test('names a size in the largest decimal unit that it reaches', () => {
		expect.assertions(4);

		expect(sizeText(0)).toBe('0 byte');
		expect(sizeText(999)).toBe('999 byte');
		expect(sizeText(180_330_000)).toBe('180 MB');
		expect(sizeText(1_450_000_000)).toBe('1.45 GB');
	});
});
