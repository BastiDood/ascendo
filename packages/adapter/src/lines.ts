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
