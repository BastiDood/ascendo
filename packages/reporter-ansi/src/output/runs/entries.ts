import { INDENT } from '#output/notation.ts';
import { GAP, padCell, type Cell, type Paint } from '#output/table.ts';

/** A titled section with one row for each entry. Its first detail follows the label. The other details indent under it. */
export function entryLines(title: string, paint: Paint, entries: readonly Entry[]) {
	if (entries.length === 0) return [];

	const lines = [paint('bold', title)];
	for (const { label, score, details } of entries) {
		const cell = typeof score === 'undefined' ? '' : `${GAP}${padCell(score, 0, true, paint)}`;
		lines.push(
			`${INDENT}${label}${cell}`,
			...details.map(detail => `${INDENT}${INDENT}${detail}`),
		);
	}
	return lines;
}

/** A run or a group of runs with one outcome. It carries the lines that explain the outcome. */
export interface Entry {
	readonly label: string;
	/** Absent for a section without scores. */
	readonly score?: Cell;
	readonly details: readonly string[];
}
