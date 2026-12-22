import { createReadStream } from 'node:fs';

import { z } from 'zod';

/** Node types each chunk of a stream as `any`. */
const Chunk = z.string();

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
	let open: string[] = [];
	for await (const data of createReadStream(file, 'utf8')) {
		const chunk = Chunk.parse(data);
		let start = 0;
		for (let end = chunk.indexOf('\n'); end !== -1; end = chunk.indexOf('\n', start)) {
			open.push(chunk.slice(start, end + 1));
			yield open.join('');
			open = [];
			start = end + 1;
		}

		if (start < chunk.length) open.push(chunk.slice(start));
	}

	if (open.length > 0) yield open.join('');
}
