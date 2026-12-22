import { describe, expect, test } from 'vitest';

import { linesOf } from './lines.ts';

describe(linesOf, () => {
	test('ends each line at its newline and ends a text that ends with one with an empty line', () => {
		expect.assertions(1);

		expect(linesOf('a\r\n\nbc\n').toArray()).toStrictEqual([
			{ line: 'a\r', start: 0, end: 2 },
			{ line: '', start: 3, end: 3 },
			{ line: 'bc', start: 4, end: 6 },
			{ line: '', start: 7, end: 7 },
		]);
	});
});
