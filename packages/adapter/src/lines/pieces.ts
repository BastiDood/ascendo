import { z } from 'zod';

/** Node types each chunk of a stream as `any`. */
const Chunk = z.string();

export async function* pieces(chunks: AsyncIterable<unknown>) {
	const open: string[] = [];
	for await (const data of chunks) {
		const chunk = Chunk.parse(data);
		let start = 0;
		for (let end = chunk.indexOf('\n'); end !== -1; end = chunk.indexOf('\n', start)) {
			const line = chunk.slice(start, end + 1);
			start = end + 1;
			if (open.length === 0) {
				yield line;
				continue;
			}

			open.push(line);
			yield open.join('');
			open.length = 0;
		}

		if (start < chunk.length) open.push(chunk.slice(start));
	}

	if (open.length > 0) yield open.join('');
}
