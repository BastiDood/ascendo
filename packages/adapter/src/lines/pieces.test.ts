import { Readable } from 'node:stream';

import { expect, test } from 'vitest';

import { pieces } from './pieces.ts';

test('reassembles split lines and preserves the unfinished tail', async () => {
	expect.assertions(1);

	const chunks = Readable.from(['a', 'b\r', '\nc\u2028d\n\npa', 'rt']);
	await expect(Array.fromAsync(pieces(chunks))).resolves.toStrictEqual([
		'ab\r\n',
		'c\u2028d\n',
		'\n',
		'part',
	]);
});
