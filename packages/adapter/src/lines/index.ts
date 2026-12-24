import { createReadStream } from 'node:fs';

import { pieces } from './pieces.ts';

/**
 * Each line of `text` with the offset of its start and of its end before its `\n`. A text that ends
 * with `\n` ends with an empty line. Only `\n` ends a line.
 */
export function* linesOf(text: string) {
	let start = 0;
	while (true) {
		const newline = text.indexOf('\n', start);
		const end = newline === -1 ? text.length : newline;
		yield { line: text.slice(start, end), start, end };
		if (newline === -1) return;
		start = newline + 1;
	}
}

/** Each line of the file without its `\n`. The text after the last `\n` is no line. */
export async function* readLines(file: string) {
	for await (const piece of piecesOf(file)) if (piece.endsWith('\n')) yield piece.slice(0, -1);
}

/** The text of the file line by line with each `\n`. No piece splits a line. */
export async function* piecesOf(file: string) {
	const stream = createReadStream(file, 'utf8');
	yield* pieces(stream);
}
