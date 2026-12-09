import { describe, expect, test } from 'vitest';

import { formatAttempts } from './output.ts';

describe('attempt labels', () => {
	test('collapses consecutive attempts into ranges', () => {
		expect.assertions(1);

		expect(formatAttempts([1, 2, 3, 5, 7, 8])).toBe('#1-3, #5, #7-8');
	});
});
