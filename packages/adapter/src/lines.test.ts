import { mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { linesOf, readLines } from './lines.ts';
import { copyRedacted } from './redact.ts';

/** A stream reads at most this many bytes at once. */
const CHUNK = 65_536;

test('reads each line whole across the chunks of the stream', async () => {
	expect.assertions(2);

	await using temp = await mkdtempDisposable(join(tmpdir(), 'ascendo-'));
	const from = join(temp.path, 'from.jsonl');
	const to = join(temp.path, 'to.jsonl');
	// A two-byte letter and the credential lie on the border of a chunk. U+2028 ends no line.
	const lines = [
		`${'a'.repeat(CHUNK - 1)}\u00E9`,
		'b\u2028c\r',
		`${'d'.repeat(CHUNK - 12)}secret`,
	];
	await writeFile(from, `${lines.join('\n')}\npart`);

	await expect(Array.fromAsync(readLines(from))).resolves.toStrictEqual(lines);
	await copyRedacted({ from, to }, 'secret');
	await expect(readFile(to, 'utf8')).resolves.toBe(
		`${lines.join('\n')}\npart`.replace('secret', '{{ascendo:credential}}'),
	);
});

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
