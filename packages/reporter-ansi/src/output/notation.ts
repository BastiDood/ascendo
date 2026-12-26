export const INDENT = '  ';
export const UNAVAILABLE = '\u229F Unavailable';

/** Consecutive attempts collapse into a range, so that `#1-3` stands for three runs with one outcome. */
export function formatAttempts(attempts: Iterable<number>) {
	const ranges: { first: number; last: number }[] = [];
	for (const attempt of attempts) {
		const range = ranges.at(-1);
		if (range?.last === attempt - 1) range.last = attempt;
		else ranges.push({ first: attempt, last: attempt });
	}

	return ranges
		.map(({ first, last }) => (first === last ? `#${first}` : `#${first}-${last}`))
		.join(' ');
}
